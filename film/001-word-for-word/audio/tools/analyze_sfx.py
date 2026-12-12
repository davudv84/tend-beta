"""Measure SFX candidates and draw one spectrogram sheet (no listening is claimed).
  python3 analyze_sfx.py <out.png> <file> [<file> ...]
Per file: duration, true peak (4x oversampled), LUFS (short files: n/a), onset time, attack (10->90 % envelope),
-30 dB decay time after the peak, spectral centroid, low-end share (<120 Hz), count of transients.
"""
import sys, json
import numpy as np, librosa, pyloudnorm as pyln
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

out, files = sys.argv[1], sys.argv[2:]
fig, axes = plt.subplots(len(files), 1, figsize=(14, 1.25 * len(files)), squeeze=False)
for ax, f in zip(axes[:, 0], files):
    y, sr = librosa.load(f, sr=48000, mono=True)
    up = librosa.resample(y, orig_sr=sr, target_sr=sr * 4)
    tp = 20 * np.log10(np.max(np.abs(up)) + 1e-9)
    try:
        lufs = round(pyln.Meter(sr).integrated_loudness(y), 1)
    except Exception:
        lufs = None
    env = librosa.feature.rms(y=y, frame_length=480, hop_length=120)[0]
    t = np.arange(len(env)) * 120 / sr
    pk = int(np.argmax(env)); pkv = env[pk]
    onset = t[np.argmax(env > pkv * 0.1)]
    a10 = np.argmax(env > pkv * 0.1); a90 = np.argmax(env > pkv * 0.9)
    after = env[pk:]; below = np.where(after < pkv * 10 ** (-30 / 20))[0]
    decay = (below[0] * 120 / sr) if len(below) else None
    S = np.abs(librosa.stft(y, n_fft=2048, hop_length=256))
    freqs = librosa.fft_frequencies(sr=sr, n_fft=2048)
    cent = float((S.sum(1) * freqs).sum() / (S.sum() + 1e-9))
    low = float(S[freqs < 120].sum() / (S.sum() + 1e-9))
    onsets = librosa.onset.onset_detect(y=y, sr=sr, units="time", backtrack=False)
    row = {"file": f.split("/")[-1], "dur": round(len(y) / sr, 2), "true_peak_db": round(tp, 1), "lufs": lufs,
           "onset_s": round(float(onset), 3), "attack_ms": round((a90 - a10) * 120 / sr * 1000, 1),
           "decay_-30dB_s": round(decay, 2) if decay is not None else None, "centroid_hz": int(cent),
           "low_share": round(low, 3), "transients": len(onsets)}
    print(json.dumps(row, default=float))
    D = librosa.amplitude_to_db(S, ref=np.max)
    ax.imshow(D, origin="lower", aspect="auto", cmap="magma", vmin=-80, vmax=0,
              extent=[0, len(y) / sr, 0, sr / 2000])
    ax.set_ylim(0, 16); ax.set_yticks([0, 4, 8, 12, 16])
    ax.text(0.005, 0.8, row["file"], transform=ax.transAxes, color="w", fontsize=8)
    ax.plot(t, 16 * env / (pkv + 1e-9), color="c", lw=0.6)
plt.tight_layout(); plt.savefig(out, dpi=80)
