"""Objective measurements of voice takes (no listening is claimed): duration, speech rate, pause map,
pitch range and movement, loudness, and a local Whisper transcript as an intelligibility check.

  python3 analyze_vo.py <wav> [<wav> ...]
"""
import sys, json
import numpy as np, librosa, pyloudnorm as pyln
from faster_whisper import WhisperModel

_model = None


def asr(path):
    global _model
    _model = _model or WhisperModel("small.en", device="cpu", compute_type="int8")
    segs, _ = _model.transcribe(librosa.load(path, sr=16000, mono=True)[0], word_timestamps=True, beam_size=5)
    words = [(w.word.strip(), round(w.start, 2), round(w.end, 2), round(w.probability, 2)) for s in segs for w in s.words]
    return words


def measure(path):
    y, sr = librosa.load(path, sr=48000, mono=True)
    dur = len(y) / sr
    loud = pyln.Meter(sr).integrated_loudness(y)
    # voiced regions and pauses (energy below -45 dBFS for >= 120 ms)
    rms = librosa.feature.rms(y=y, frame_length=1024, hop_length=240)[0]
    db = 20 * np.log10(rms + 1e-9)
    t = np.arange(len(db)) * 240 / sr
    voiced = db > -45
    pauses, start = [], None
    for i, v in enumerate(voiced):
        if not v and start is None:
            start = t[i]
        if v and start is not None:
            if t[i] - start >= 0.12 and start > 0.05:
                pauses.append((round(start, 2), round(t[i] - start, 2)))
            start = None
    f0, vflag, _ = librosa.pyin(y, fmin=60, fmax=400, sr=sr, frame_length=2048, hop_length=480)
    f0 = f0[~np.isnan(f0)]
    semis = 12 * np.log2(f0 / np.median(f0)) if len(f0) else np.array([0])
    words = asr(path)
    return {
        "file": path.split("/")[-1], "dur_s": round(dur, 2), "lufs": round(loud, 1),
        "f0_median_hz": round(float(np.median(f0)), 1) if len(f0) else None,
        "pitch_range_st_p5_p95": round(float(np.percentile(semis, 95) - np.percentile(semis, 5)), 1),
        "pitch_movement_st_sd": round(float(np.std(semis)), 2),
        "pauses_s": pauses,
        "words_per_s_speaking": round(len(words) / max(0.1, dur - sum(p[1] for p in pauses)), 2),
        "asr": " ".join(w[0] for w in words),
        "asr_min_word_prob": min((w[3] for w in words), default=None),
    }


if __name__ == "__main__":
    for p in sys.argv[1:]:
        print(json.dumps(measure(p)))
