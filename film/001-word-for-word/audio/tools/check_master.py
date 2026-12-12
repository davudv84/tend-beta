"""Machine intelligibility check of the master (not a listening test): mono fold-down, phone band 300-3400 Hz,
narrowband 8 kHz, then faster-whisper small.en; reports word accuracy against the script per condition."""
import json, re, sys
import numpy as np, soundfile as sf, librosa
from scipy.signal import butter, sosfilt
from faster_whisper import WhisperModel

SCRIPT = " ".join(c["text"] for c in json.load(open("stems/vo_cues.json")))
norm = lambda s: re.sub(r"[^a-z' ]", " ", s.lower().replace("tend", "tend")).split()
x, sr = sf.read(sys.argv[1] if len(sys.argv) > 1 else "stems/master_48k24.wav")
mono = x.mean(1)
phone = sosfilt(butter(4, [300, 3400], "bandpass", fs=sr, output="sos"), mono)
nb = librosa.resample(librosa.resample(phone, orig_sr=sr, target_sr=8000), orig_sr=8000, target_sr=16000)
model = WhisperModel("small.en", compute_type="int8")

def wer_words(ref, hyp):
    r, h = norm(ref), norm(hyp)
    d = np.zeros((len(r) + 1, len(h) + 1), int); d[:, 0] = range(len(r) + 1); d[0, :] = range(len(h) + 1)
    for i in range(1, len(r) + 1):
        for j in range(1, len(h) + 1):
            d[i, j] = min(d[i - 1, j] + 1, d[i, j - 1] + 1, d[i - 1, j - 1] + (r[i - 1] != h[j - 1]))
    return d[-1, -1] / len(r)

out = {}
for name, y in (("mono_fullband", librosa.resample(mono, orig_sr=sr, target_sr=16000)),
                ("phone_band_300_3400", librosa.resample(phone, orig_sr=sr, target_sr=16000)),
                ("narrowband_8k", nb)):
    segs, _ = model.transcribe(y.astype(np.float32), language="en", word_timestamps=True)
    words = [w for s in segs for w in s.words]
    hyp = " ".join(w.word.strip() for w in words)
    out[name] = {"word_error_rate": round(wer_words(SCRIPT, hyp), 3), "min_word_prob": round(min(w.probability for w in words), 2), "heard": hyp}
print(json.dumps(out, indent=1))
json.dump(out, open("stems/intelligibility_check.json", "w"), indent=1)
