# TEND launch films

Three 16:9 films built in code with [Remotion](https://remotion.dev): `tend-launch`, `tend-ask-me-first`, `tend-your-keys`.
Style references (Launchscene, AI-annotated): Probo "SOC 2 in a week", Primer, ElevenLabs Agents. Nothing is copied from them; the UI, copy and colors are TEND's own.

```bash
cd videos && npm install
npx remotion studio          # preview and tweak
npx remotion render src/index.ts tend-launch out/tend-launch.mp4
```

Voiceover: lines live in `vo.json`. `vo.py` regenerates `public/vo/*.wav` and `src/vo-timings.json` with the local
[Kokoro](https://github.com/thewh1teagle/kokoro-onnx) model (voice `af_heart`); scene timing follows the voice automatically.
Run it with `pip install kokoro-onnx soundfile`, then `python vo.py . af_heart <folder with kokoro-v1.0.onnx and voices-v1.0.bin>`.
To use a different voice, replace the wav files with the same names and update the durations in `src/vo-timings.json`.

No music yet: add a licensed track with `<Audio>` in `src/scenes.tsx` (`film`).
