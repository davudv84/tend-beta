"""Film 001 mix: places the ElevenLabs VO lines and SFX on the film timeline, writes 48 kHz/24-bit stems + master,
and the spotting sheet generated from the same cue list. Run from audio/: python3 tools/mix.py
Every SFX is an ElevenLabs Sound Effects generation (sfx/gen/*.mp3); nothing here synthesizes sound."""
import json
import numpy as np, librosa, soundfile as sf, pyloudnorm as pyln
from scipy.signal import butter, sosfilt, resample_poly

SR, DUR = 48000, 42.0
N = int(SR * DUR)
meter = pyln.Meter(SR)
db = lambda x: 10 ** (x / 20)

# ---------- VO: speech onset (energy, not Whisper) lands on the cue ----------
VO = [  # (film time of speech onset, take, line index, text)
    (1.20, "A", 0, "You ask in intentions."), (4.00, "A", 1, "Agents act in exact words."),
    (8.20, "A", 2, "Tend holds it here, before anything runs."), (11.60, "A", 3, "Some words never become actions."),
    (17.00, "A", 4, "Some wait for you."), (18.95, "A", 5, "Exactly as written."),
    (20.70, "A", 6, "Allow it once,"), (21.90, "A", 7, "it runs once."),
    (25.00, "A", 8, "Everything you've allowed goes straight through."), (29.20, "A", 9, "And every word is kept."),
    (33.50, "B", 10, "Your agents ask."), (35.30, "B", 11, "You decide."),
]

def speech_bounds(y, thr=30):
    hop = SR // 100
    rms = librosa.feature.rms(y=y, frame_length=hop * 2, hop_length=hop)[0]
    on = np.where(20 * np.log10(rms + 1e-9) > 20 * np.log10(rms.max()) - thr)[0]
    return on[0] * hop / SR, (on[-1] + 2) * hop / SR

hp = butter(2, 80, "highpass", fs=SR, output="sos")
vo = np.zeros(N); vo_rows = []
for t, take, n, txt in VO:
    y, _ = librosa.load(f"vo/lines/final_lily_v3_take{take}/{n:02d}.wav", sr=SR, mono=True)
    y = sosfilt(hp, y)
    s0, s1 = speech_bounds(y)
    y = y[max(0, int((s0 - .12) * SR)): int((s1 + .25) * SR)]  # 120 ms pre-roll keeps breath/onset, 250 ms tail
    y *= db(-20 - meter.integrated_loudness(np.pad(y, (0, SR))))  # every line at the same speech loudness
    y[:int(.01 * SR)] *= np.linspace(0, 1, int(.01 * SR)); y[-int(.04 * SR):] *= np.linspace(1, 0, int(.04 * SR))
    i = int((t - .12) * SR); vo[i:i + len(y)] += y[:N - i]
    vo_rows.append((t, t + (len(y) / SR) - .37, f"VO L{n:02d}", f"take {take} line {n}", txt))

# ---------- SFX ----------
def load(name):
    y, _ = librosa.load(f"sfx/gen/{name}.mp3", sr=SR, mono=True)
    return y

def hits(name, length, wait=.06):
    """Individual transients from a generation: (onset-aligned slices)."""
    y = load(name)
    on = librosa.onset.onset_detect(y=y, sr=SR, units="samples", backtrack=True, wait=int(wait * SR / 512))
    out = []
    for o in on:
        s = y[max(0, o - int(.004 * SR)): o + int(length * SR)].copy()
        f = int(.02 * SR); s[-f:] *= np.linspace(1, 0, f)
        if np.abs(s).max() > .05: out.append(s)
    return out

def onset(y):
    env = np.abs(y); return int(np.argmax(env > env.max() * .3))

sfx = np.zeros((N, 2)); amb = np.zeros((N, 2)); rows = []
def place(y, t, peak_db, pan=0.0, at="onset", bus=None, cue="", src="", note=""):
    """Put y so its onset (or peak) lands on t, peak-normalised to peak_db dBFS, constant-power pan."""
    bus = sfx if bus is None else bus
    y = y / (np.abs(y).max() + 1e-9) * db(peak_db)
    ref = onset(y) if at == "onset" else int(np.argmax(np.abs(y))) if at == "peak" else 0
    i = int(t * SR) - ref
    if i < 0: y, i = y[-i:], 0
    y = y[:N - i]
    th = (pan + 1) * np.pi / 4
    bus[i:i + len(y), 0] += y * np.cos(th); bus[i:i + len(y), 1] += y * np.sin(th)
    if cue: rows.append((t, cue, src, f"{peak_db:+.0f} dBFS pk, pan {pan:+.1f}", note))

T = dict(dot=.5, enter=1.0, m1=3.5, slide1=7.8, never=11.15, type2=14.55, enter2=15.25, m2=15.4, slide2=16.85,
         click=20.85, m3=24.95, cross=26.13, sq=37.95, exit=38.25)
typing = hits("typing_b", .11); sorts = hits("sorts_a", .07, .03); latch = hits("latch_c", .25, .1)
rng = np.random.default_rng(1)

# Act 1
place(typing[3], T["dot"], -20, -.15, cue="Key (period typed)", src="typing_b", note="one keystroke")
y = load("enter_a"); place(y[int(.5 * SR):int(.78 * SR)], T["enter"], -17, -.15, cue="Enter", src="enter_a", note="main hit only")
for j in range(0, 25, 2):  # metal sorts as each mono letter lands
    place(sorts[(j * 7) % len(sorts)], T["m1"] + .06 + j * .03 + .09, -27 - 3 * rng.random(), -.3 + j * .02,
          cue="Sorts (letters rewrite)" if j == 0 else "", src="sorts_a", note="13 single clicks, one per other letter")
place(load("pressure_a"), 6.3, -30, 0, at="start", bus=amb, cue="Pressure bed under the hold", src="pressure_a", note="ducked under VO")
place(latch[0], T["slide1"], -11, .35, cue="Latch (string stops at the line)", src="latch_c", note="first click")
place(load("never_a"), T["never"], -9, 0, cue="Never thud (Blocked row)", src="never_a")
# Act 2
for i, ch in enumerate("Ship my fix."):
    if ch != " ": place(typing[(i * 5 + 2) % len(typing)], T["type2"] + i * .05, -22 - 2 * rng.random(), -.15,
                        cue="Typing" if i == 0 else "", src="typing_b", note="one keystroke per letter, 50 ms apart")
place(y[int(.5 * SR):int(.78 * SR)], T["enter2"], -18, -.15, cue="Enter", src="enter_a")
for j in range(0, 38, 3):
    place(sorts[(j * 5 + 1) % len(sorts)], T["m2"] + .06 + j * .02 + .09, -28 - 3 * rng.random(), -.35 + j * .015,
          cue="Sorts" if j == 0 else "", src="sorts_a", note="13 clicks")
place(latch[1 % len(latch)], T["slide2"], -13, .35, cue="Latch (held)", src="latch_c", note="second click")
place(load("press_a"), T["click"], -15, .1, cue="Allow once: press", src="press_a")
ya = load("allow_b"); place(ya, T["click"] + .1, -16, .1, at="peak", cue="Allow once: release", src="allow_b", note="peak-aligned")
# Act 3
for j in range(0, 20, 2):
    place(sorts[(j * 3 + 4) % len(sorts)], T["m3"] + .06 + j * .03 + .09, -29 - 3 * rng.random(), -.3 + j * .03,
          cue="Sorts" if j == 0 else "", src="sorts_a", note="10 clicks")
yp = load("pass_a")
place(yp, T["cross"], -16, .2, at="peak", cue="Air pass (straight through)", src="pass_a", note="peak on the crossing")
place(load("pen_a"), 31.05, -24, -.1, at="start", cue="Pen (every word is kept)", src="pen_a", note="after the line, not under it")
# End
place(latch[0], T["sq"], -17, 0, cue="Request square lands", src="latch_c")
place(load("glass_b"), T["exit"], -13, 0, cue="Signature tone (mark complete)", src="glass_b")
# Room tone: the generation is very quiet (-62 dBTP), used as a low bed with fades
yr = load("roomtone_b"); yr = np.concatenate([yr, yr[::-1], yr, yr[::-1], yr])[:N]
f = SR; yr[:f] *= np.linspace(0, 1, f); yr[-2 * f:] *= np.linspace(1, 0, 2 * f)
place(yr, 0, -42, 0, at="start", bus=amb, cue="Room tone bed", src="roomtone_b", note="looped with mirrored joins")

# ---------- ducking: ambience dips 5 dB under speech ----------
env = np.convolve(np.abs(vo), np.ones(int(.05 * SR)) / int(.05 * SR), "same")
spk = (env > db(-45)).astype(float)
k = int(.15 * SR); spk = np.convolve(spk, np.ones(k) / k, "same")
amb *= (1 - (1 - db(-5)) * np.clip(spk, 0, 1))[:, None]

# ---------- master ----------
vo2 = np.stack([vo, vo], 1)
mix = vo2 + sfx + amb
g = db(-14 - meter.integrated_loudness(mix))
vo2, sfx, amb, mix = vo2 * g, sfx * g, amb * g, mix * g

def true_peak(x):
    return 20 * np.log10(np.abs(resample_poly(x, 4, 1, axis=0)).max() + 1e-12)

def limit(x, ceil_db=-1.2):
    """Look-ahead peak limiter on 4x-oversampled peaks: 1.5 ms attack, 80 ms release."""
    pk = np.abs(resample_poly(x, 4, 1, axis=0)).max(1).reshape(-1, 4).max(1)[:len(x)]
    gain = np.minimum(1, db(ceil_db) / (pk + 1e-12))
    la = int(.0015 * SR)
    gain = np.minimum.accumulate(np.lib.stride_tricks.sliding_window_view(np.pad(gain, (0, la), constant_values=1), la + 1).min(1)[None])[0]
    out = np.empty_like(gain); r = np.exp(-1 / (.08 * SR)); cur = 1.0
    for i, gv in enumerate(gain):
        cur = gv if gv < cur else gv + (cur - gv) * r
        out[i] = cur
    return x * out[:, None], 20 * np.log10(out.min())

vo2, vo_gr = limit(vo2, -1.5)  # VO bus peak control so the stem itself stays clean
mix = vo2 + sfx + amb
mix, gr = limit(mix)
for _ in range(3):  # loudness after limiting, nudge back to target
    d = -14 - meter.integrated_loudness(mix)
    if abs(d) < .1: break
    mix, gr = limit(mix * db(d))
fade = int(.5 * SR); mix[-fade:] *= np.linspace(1, 0, fade)[:, None]

import os
os.makedirs("stems", exist_ok=True)
for name, x in (("vo", vo2), ("sfx", sfx), ("ambience", amb), ("master", mix)):
    sf.write(f"stems/{name}_48k24.wav", x.astype(np.float32), SR, subtype="PCM_24")

# ---------- measurements (numbers, not listening) ----------
mono = mix.mean(1)
bp = butter(4, [300, 3400], "bandpass", fs=SR, output="sos")
phone = sosfilt(bp, mono)
stats = {
    "integrated_lufs": round(meter.integrated_loudness(mix), 2),
    "true_peak_dbtp": round(true_peak(mix), 2),
    "limiter_max_gain_reduction_db": round(gr, 2), "vo_bus_limiter_max_gr_db": round(vo_gr, 2),
    "stem_true_peaks_dbtp": {n: round(true_peak(x), 2) for n, x in (("vo", vo2), ("sfx", sfx), ("ambience", amb))},
    "mono_fold_lufs": round(meter.integrated_loudness(mono), 2),
    # (L+R)/2 of a fully correlated mix reads 3.01 LU below the 2-channel sum; anything beyond that is cancellation
    "mono_loss_beyond_channel_sum_lu": round(meter.integrated_loudness(mono) - meter.integrated_loudness(mix) + 3.01, 2),
    "phone_band_300_3400_lufs": round(meter.integrated_loudness(phone), 2),
    "vo_stem_lufs": round(meter.integrated_loudness(vo2), 2),
    "lr_correlation": round(float(np.corrcoef(mix[:, 0], mix[:, 1])[0, 1]), 3),
}
json.dump(stats, open("stems/master_stats.json", "w"), indent=1)
print(json.dumps(stats, indent=1))

# ---------- spotting sheet ----------
with open("spotting.md", "w") as fh:
    fh.write("# Sound spotting sheet (generated by tools/mix.py)\n\nTimes are film seconds at 60 fps (frame = t x 60). "
             "SFX are ElevenLabs Sound Effects generations; prompts in sfx/prompts.tsv. VO onsets are measured speech onsets.\n\n")
    fh.write("| Time | Frame | Cue | Source | Level / pan | Note |\n|---|---|---|---|---|---|\n")
    allrows = [(t, c, s, l, n) for t, c, s, l, n in rows] + [(t0, f"{c}: \"{txt}\"", s, "-20 LUFS per line", f"ends {t1:.2f}") for t0, t1, c, s, txt in vo_rows]
    for t, c, s, l, n in sorted(allrows):
        fh.write(f"| {t:.2f} | {round(t * 60)} | {c} | {s} | {l} | {n} |\n")
json.dump([{"t0": round(a, 3), "t1": round(b, 3), "text": txt} for a, b, _, _, txt in vo_rows], open("stems/vo_cues.json", "w"), indent=1)
