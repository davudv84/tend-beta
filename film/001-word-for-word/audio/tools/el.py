"""Small ElevenLabs client for the film. The API key is injected by the session's network proxy; it is never read or stored here.

  python3 el.py tts <voice_id> <model_id> <out_basename> "<text>" [stability] [similarity] [style] [speed]
  python3 el.py sfx <out_basename> "<prompt>" [duration_s] [prompt_influence]
  python3 el.py credits

Every call appends its exact request (minus nothing secret: there is nothing secret in it) and the credit delta to ../provenance.jsonl.
"""
import base64, json, sys, time, urllib.request, urllib.error
from pathlib import Path

API = "https://api.elevenlabs.io"
HERE = Path(__file__).resolve().parent
PROV = HERE.parent / "provenance.jsonl"


def call(method, path, body=None, raw=False, tries=6):
  for attempt in range(tries):
    req = urllib.request.Request(API + path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json", "xi-api-key": "proxy-injected"})
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            data = r.read()
            return data if raw else json.loads(data)
    except urllib.error.HTTPError as e:
        if e.code == 429 and attempt < tries - 1:
            time.sleep(15 * (attempt + 1)); continue
        sys.exit(f"HTTP {e.code}: {e.read().decode()[:600]}")


def used():
    return call("GET", "/v1/user/subscription")["character_count"]


def log(entry):
    with PROV.open("a") as f:
        f.write(json.dumps(entry) + "\n")


def tts(voice, model, out, text, stability=0.5, similarity=0.75, style=0.0, speed=1.0):
    before = used()
    settings = {"stability": float(stability), "similarity_boost": float(similarity), "speed": float(speed)}
    if model == "eleven_multilingual_v2":
        settings |= {"style": float(style), "use_speaker_boost": True}
    body = {"text": text, "model_id": model, "voice_settings": settings}
    fmt = "pcm_48000"
    res = call("POST", f"/v1/text-to-speech/{voice}/with-timestamps?output_format={fmt}", body)
    pcm = base64.b64decode(res["audio_base64"])
    out = Path(out).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    import wave
    with wave.open(str(out.with_suffix(".wav")), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(48000); w.writeframes(pcm)
    out.with_suffix(".align.json").write_text(json.dumps(res.get("alignment"), indent=0))
    after = used()
    log({"t": time.strftime("%Y-%m-%dT%H:%M:%S"), "kind": "tts", "file": str(out.with_suffix(".wav").relative_to(HERE.parent)),
         "voice_id": voice, "model_id": model, "output_format": fmt, "voice_settings": settings, "text": text, "credits": after - before})
    print(out.with_suffix(".wav"), f"{len(pcm)/96000:.2f}s", "credits", after - before, "total used", after)


def sfx(out, prompt, duration=None, influence=0.6):
    body = {"text": prompt, "prompt_influence": float(influence), "output_format": "mp3_44100_192"}
    if duration not in (None, "", "auto"):
        body["duration_seconds"] = float(duration)
    data = call("POST", "/v1/sound-generation?output_format=mp3_44100_192", body, raw=True)
    out = Path(out).resolve().with_suffix(".mp3")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(data)
    log({"t": time.strftime("%Y-%m-%dT%H:%M:%S"), "kind": "sfx", "file": str(out.relative_to(HERE.parent)), "endpoint": "/v1/sound-generation",
         "request": body, "credits": None})
    print(out, len(data), "bytes")


if __name__ == "__main__":
    cmd, *a = sys.argv[1:]
    if cmd == "tts":
        tts(*a)
    elif cmd == "sfx":
        sfx(*a)
    elif cmd == "credits":
        s = call("GET", "/v1/user/subscription")
        print(s["character_count"], "/", s["character_limit"])
