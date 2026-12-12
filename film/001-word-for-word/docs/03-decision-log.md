# Decision log

Decisions made without waiting for approval, as the brief allows, with the evidence for each. "Measured" means a number from a script; nothing here was judged by listening, because this environment has no audio playback.

## Concept
- Five territories were developed (01-creative-development.md). "Word for Word" was chosen because it is the only one whose central image is TEND's real behaviour: the approval card literally shows "The exact request" and "Allow once" runs that exact request one time. It needs no invented metric or customer.
- No logo bumper. Frame 0 is a composed shot: label, sentence, live caret.
- One accent colour (sage). Clay appears only where the real UI already uses it (the Blocked badge).

## Product truth
- The UI is never redrawn. Every product shot is a Playwright capture of the real TEND app (this repo, `next dev`) running locally against an empty sandbox data dir, with a sandbox agent making three requests through `examples/claude-quickstart/tend-client.mjs`. The agent "Ops agent" and its three rules (`drop_table:delete` never, `shell:Bash` ask first, `lookup_order:read` allow) were registered with the repo's own `scripts/tester-agent.mjs`; the approval was given by clicking Allow once in the app (Playwright). The "Blocked", "Approved" and "Ran" states on screen are what TEND recorded for those calls. Nothing touched production.
- The pointer is a generic arrow drawn over the capture. The hover state of "Allow once" is the real hover state, captured.
- Sample data is labelled on screen: "Real TEND interface · sample data".

## Typography and colour
- Brand tokens are copied from `src/app/globals.css`, not sampled. Fonts are Geist and Geist Mono (OFL), the same families the app loads.
- Match cuts depend on the app's mono type being Geist Mono: the measured advance in the capture (8.342 CSS px at 14 px = 0.596 em) matches Geist Mono's 0.6 em, so a string drawn in the film lands on the capture's glyphs.
- LaunchScene `readability_check` flagged the `faint` token (#7a7363) at 4.04:1 against the background, under the 4.5:1 benchmark, for the "YOU ASK / YOUR AGENT SENDS" labels and the URL. They now use `muted-foreground` (#a8a090). Labels were also raised from 17 px to 22 px after probe stills showed them too small for a phone.
- Product shots were scaled up (1.5 to 1.65 to 1.85x) after the first probe sheet: at 1.5x the 13 px table text was about 20 px on a 1080p frame.

## Voice
- Auditioned four ElevenLabs default voices on the hook line (eleven_v4, stability 0.5, speed 0.95): River, Lily, George, Eric. Measured: minimum Whisper word probability River 0.56, Lily 0.85, George 0.85, Eric 0.88; pitch spread River 3.3, Lily 4.6, George 5.6 st (19.5 st range: trailer-like), Eric 5.4.
- Full-script finals: Lily 0.82 minimum word probability at 2.51 words/s; Eric 0.28 with "Tend" heard as "attend". Lily chosen.
- eleven_v3 with audio tags gave a lower, calmer register (median f0 about 175 Hz) and natural pauses; final takes A and B on v3.
- Per-line choice by measurement: take A for lines 0 to 9, take B for lines 10 and 11.
- No voice cloning, no imitation of a person. ElevenLabs default voice only.

## Sound
- 19 cues were written as prompts and generated with ElevenLabs Sound Effects (sfx/prompts.tsv), 2 variants for most. Takes were chosen by spectrogram and measurement (review/sfx_sheet_*.png): latch_c (2.5 ms attack, clean two clicks), typing_b (cleaner transients), sorts_a (bright, dense single clicks), never_a (low share 0.50, single soft thud), press_a, allow_b, pass_a, glass_b (louder, 0.78 s decay), pen_a, pressure_a, roomtone_b.
- Rejected: never_b (a burst of 20 transients, not one thud), latch_a/b (smeared 250 to 310 ms attacks), sorts_b (a regular rhythm that reads as a clock).
- No music. The film runs on voice, near-silence and a small set of mechanical sounds; a score would fight the "nothing is summarized away" register.
- Mix: VO lines each normalised to the same speech loudness, 80 Hz high-pass, VO bus peak limiter (rare transients, max 5.6 dB), ambience ducked 5 dB under speech, master -14.05 LUFS / -1.2 dBTP. Spotting sheet: audio/spotting.md.

## LaunchScene MCP
- Inspected: it is a reference and measurement service (search, references, plan critique, readability, render measurement), not a renderer. The film is rendered locally with Playwright and ffmpeg.
- Used: `search_scenes`/`search_videos` for references (the corpus default of UI zoom plus cursor demos was used as a negative reference); `critique_plan` (hook 3.5 s and demo 9.9 s sit in the corpus middle half; problem 2.7 s and feature reveal in the lower quarter, kept on purpose because the VO carries them; CTA 9.3 s in the upper quarter, kept because the mark assembly is the payoff); `readability_check` (led to the contrast and size changes above; also flags the ledger shot's small 1.2x text, kept because it is a texture shot under VO, not copy to read).
- `save_render` uploads the render to a private LaunchScene project. It asks for the user's yes first, so it was not called; see the final report.

## Rendering
- 60 fps: the slides, pass-through and match-cut pullbacks move 40 to 70 px per frame; at 30 fps they strobe.
- Deterministic seek(t) canvas engine; 6 subframes with a 180-degree shutter only in the fast windows; 4K by rendering at deviceScaleFactor 2.
