# TEND · Film 001 · "Word for Word"

A 42 s brand film. People ask in intentions; agents act in exact words; TEND is the line where the exact words wait for you.

## Deliverables (`deliverables/`)
| File | What |
|---|---|
| TEND_film001_word-for-word_16x9_2160p60.mp4 | Landscape master, 3840×2160, 60 fps, H.264 BT.709, AAC 256k |
| TEND_film001_word-for-word_9x16_2160x3840p60.mp4 | Vertical recomposition (not a crop), 2160×3840, 60 fps |
| TEND_film001_word-for-word_{16x9_1080p,9x16_1080x1920}.mp4 | Social-size downscales of the above |
| TEND_film001_captions_en.srt | Captions from measured VO timings |
| TEND_film001_thumbnail_16x9.png / _9x16.png | Thumbnails (frames from the film) |
| publication-copy.md | Post copy, alt text, credit line (drafts, nothing posted) |

Audio stems (48 kHz / 24-bit WAV) in `audio/stems/`: vo, sfx, ambience, master, plus master_stats.json and intelligibility_check.json.

## Read first
- docs/05-limitations.md: **the audio is from the free ElevenLabs tier**; nobody has listened to it.
- docs/03-decision-log.md: every creative decision with its evidence.
- docs/02-treatment-and-shot-list.md: treatment, final VO script, pronunciation, shot list.
- docs/04-provenance.md: where every asset came from.
- audio/spotting.md: the sound spotting sheet, generated from the mix code.

## Rebuild
```
# preview: serve build/ and open film.html (Space play, arrows step, ?f=916 for vertical, ?t=12.5 to jump)
python3 -m http.server -d build 8765
# stills / full render (needs Playwright Chromium + ffmpeg)
cd build && node render.mjs stills 169 0 7.8 12.5 && bash render_all.sh 169 916
# audio (needs librosa, pyloudnorm, scipy, soundfile)
cd audio && python3 tools/mix.py && python3 tools/check_master.py
```
Editable sources: `build/film.html` (the whole film, one seek(t) canvas engine; timeline in `T`, per-format layout in `LAY`), `audio/tools/mix.py` (cue list = spotting sheet), `audio/sfx/prompts.tsv`, `audio/vo/script_final_directed.txt`.
ElevenLabs client: `audio/tools/el.py` (reads no key; the session's proxy injected it).
