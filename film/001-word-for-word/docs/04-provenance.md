# Asset provenance

| Asset | Source | Licence / status |
|---|---|---|
| Product UI (approvals-page, approval-card-hover, activity-page) | Playwright captures (DPR 3) of this repo's app, `next dev` on localhost, empty sandbox data dir, dark theme. Script: capture/capture.js | TEND's own product. Sample data, made by capture/agent-requests.mjs and scripts/tester-agent.mjs. No production system or real customer data. |
| BrandMark geometry | src/ui/brand-mark.tsx (paths redrawn on canvas from the same coordinates) | TEND's own mark |
| Logo lockup proportions | src/components/marketing/logo.tsx (mark 24, gap 12, wordmark 15 px semibold, 0.16 em tracking) | TEND's own |
| Colours | src/app/globals.css tokens: background #11100e, foreground #ece5d6, muted-foreground #a8a090, sage #a9c2a0, border #2b2823 | TEND's own |
| Geist, Geist Mono | npm `geist@1.10.0` (build/fonts/) | SIL Open Font License 1.1 (build/fonts/OFL-Geist-LICENSE.txt) |
| Voice-over | ElevenLabs text-to-speech, model `eleven_v3`, voice "Lily" `pFZP5JQG7iQjIQuC4Bku` (ElevenLabs default voice, not a clone), stability 0.5, similarity_boost 0.75, speed 0.92, output pcm_48000. Every request is in audio/provenance.jsonl. | Generated on the account's **free** ElevenLabs tier. See 05-limitations.md before any public use. |
| Sound effects | ElevenLabs Sound Effects (`/v1/sound-generation`), prompts in audio/sfx/prompts.tsv (prompt_influence 0.7, 0.8 for room tone), mp3_44100_192. Requests in audio/provenance.jsonl. | Same free-tier caveat. |
| Pointer arrow | Drawn in code (generic arrow) | Original |
| Everything else (layout, motion, mix) | build/film.html, build/render.mjs, audio/tools/mix.py | Original work for this film |

Nothing was purchased. ElevenLabs credits used: 3,380 of the free tier's 10,000 (account counter at the time of writing).

No sound in the film was synthesized in code: mix.py only cuts, places, filters, levels and limits ElevenLabs generations.

## Audio audition / take files
- Voice auditions: audio/vo/audition/hook_{river,lily,george,eric}_v4.wav
- Full takes and alternates: audio/vo/takes/
- Per-line splits used in the mix: audio/vo/lines/final_lily_v3_take{A,B}/NN.wav (+ report.json)
- All SFX candidates: audio/sfx/gen/ ; measurement sheets: audio/review/
