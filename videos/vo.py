# Usage: python vo.py <videos dir> <kokoro voice> <model dir>
# Generates one wav per voiceover line and videos/src/vo-timings.json (seconds).
import json, sys, soundfile as sf
from kokoro_onnx import Kokoro
root, voice = sys.argv[1], sys.argv[2]
k = Kokoro(sys.argv[3] + "/kokoro-v1.0.onnx", sys.argv[3] + "/voices-v1.0.bin")
out = {}
for video, lines in json.load(open(root + "/vo.json")).items():
    out[video] = []
    for key, text in lines:
        samples, sr = k.create(text, voice=voice, speed=0.98, lang="en-us")
        path = f"vo/{video}-{key}.wav"
        sf.write(f"{root}/public/{path}", samples, sr)
        out[video].append({"key": key, "file": path, "dur": round(len(samples) / sr, 3)})
json.dump(out, open(root + "/src/vo-timings.json", "w"), indent=1)
print(json.dumps({v: sum(l["dur"] for l in ls) for v, ls in out.items()}))
