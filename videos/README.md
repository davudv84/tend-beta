# TEND launch films

Three 16:9 films built in code with [Remotion](https://remotion.dev): `tend-launch`, `tend-ask-me-first`, `tend-your-keys`.
Style references (Launchscene, AI-annotated): Probo "SOC 2 in a week", Primer, ElevenLabs Agents. Nothing is copied from them.

- Logo: TEND's own mark (`src/ui/brand-mark.tsx`) and letterspaced wordmark, as in the site header.
- Screens: the real app screenshots in `../public/screens` (`remotion.config.ts` points Remotion at the site's `public/`).
- Colors: black `#11100e`, white, and the app's green `#90baa5` only.

```bash
cd videos && npm install
npx remotion studio          # preview and tweak
npx remotion render src/index.ts tend-launch out/tend-launch.mp4
```

Silent for now. Scene pacing follows the script in `vo.json` (line lengths in `src/vo-timings.json`), so a voice
(Fish Audio or ElevenLabs) can be added later: generate one file per line, update the durations, and put an `<Audio>`
per line in `film` (`src/scenes.tsx`). No music yet either.

## `tend-film`: the single launch film (37 s)

Built on the structure of Mercury's "Books" launch film (Launchscene, AI-annotated): a two-line promise, real screens
fanned in depth, the product intro, "Introducing TEND", a dashboard click-through, three captioned feature demos, and a
wordmark close. The code is in `src/tend-film.tsx`.

- Screens: `captures/*.webp`, clicked through the read-only live demo on tendhq.dev ("Try the live demo") at 2x.
  The demo banner and the signed-in account row are cropped off; nothing else is changed.
- The demo's "Allow once" is disabled (read-only). Its active state and the "Allowed" toast are layers drawn over the capture.
- Captions are the site's own lines.

```bash
npx remotion render src/index.ts tend-film out/tend-film.mp4 --color-space=bt709
```
