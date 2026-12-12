"""Split a full VO take into its script lines using local Whisper word timings, with a little air on each side,
cut at the quietest point in the gap so no breath is chopped. Writes vo/lines/<take>/<nn>.wav and a report.

  python3 split_lines.py vo/takes/final_lily_v3_takeA.wav
"""
import sys, json, re
from pathlib import Path
import numpy as np, librosa, soundfile as sf
from faster_whisper import WhisperModel

LINES = [
    "You ask in intentions.", "Agents act in exact words.",
    "Tend holds it here, before anything runs.",
    "Some words never become actions.",
    "Some wait for you.", "Exactly as written.",
    "Allow it once,", "it runs once.",
    "Everything you've allowed goes straight through.",
    "And every word is kept.",
    "Your agents ask.", "You decide.",
]
norm = lambda s: re.sub(r"[^a-z']", "", s.lower())

src = Path(sys.argv[1])
y, sr = librosa.load(src, sr=48000, mono=True)
m = WhisperModel("small.en", device="cpu", compute_type="int8")
segs, _ = m.transcribe(librosa.load(src, sr=16000, mono=True)[0], word_timestamps=True, beam_size=5)
words = [w for s in segs for w in s.words]

out = Path("vo/lines") / src.stem
out.mkdir(parents=True, exist_ok=True)
rms = librosa.feature.rms(y=y, frame_length=960, hop_length=96)[0]

def quietest(a, b):
    i0, i1 = int(a * sr / 96), max(int(a * sr / 96) + 1, int(b * sr / 96))
    return (i0 + int(np.argmin(rms[i0:i1]))) * 96 / sr

report, wi, bounds = [], 0, []
for line in LINES:
    n = len(line.split())
    ws = words[wi:wi + n]
    got = " ".join(w.word.strip() for w in ws)
    if [norm(w.word) for w in ws] != [norm(x) for x in line.split()]:
        print("MISMATCH", line, "|", got)
    bounds.append((ws[0].start, ws[-1].end, min(w.probability for w in ws), got))
    wi += n

for i, (s, e, p, got) in enumerate(bounds):
    prev_end = bounds[i - 1][1] if i else 0.0
    next_start = bounds[i + 1][0] if i + 1 < len(bounds) else len(y) / sr
    a = quietest(max(0, prev_end), max(prev_end + 0.01, s - 0.02)) if i else max(0, s - 0.25)
    b = quietest(min(e + 0.03, next_start - 0.01), next_start) if i + 1 < len(bounds) else len(y) / sr
    clip = y[int(a * sr):int(b * sr)].copy()
    f = int(0.006 * sr)
    clip[:f] *= np.linspace(0, 1, f); clip[-f:] *= np.linspace(1, 0, f)
    sf.write(out / f"{i:02d}.wav", clip, sr, subtype="PCM_24")
    report.append({"n": i, "text": LINES[i], "heard": got, "src_start": round(a, 3), "src_end": round(b, 3),
                   "speech_start_in_clip": round(s - a, 3), "speech_end_in_clip": round(e - a, 3), "dur": round(b - a, 3), "min_word_prob": round(p, 2)})
(out / "report.json").write_text(json.dumps(report, indent=1))
for r in report:
    print(r["n"], f'{r["dur"]:.2f}s', r["min_word_prob"], r["heard"])
