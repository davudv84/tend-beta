---
name: TEND
description: The approvals layer between AI agents and their tools, shown as its own working product on a quiet near-black page.
colors:
  mint: "#5fb892"
  mint-decision: "#8dbba5"
  mint-decision-ink: "#0e1813"
  amber: "#d9a55b"
  clay: "#d9806a"
  ground-base: "#181818"
  ground-deep: "#131313"
  ground-console: "#141414"
  ground-stage: "#151515"
  surface: "#1d1d1d"
  surface-cell: "#1a1a1a"
  raised: "#242424"
  ink: "#ededed"
  ink-muted: "#a3a3a3"
  hairline: "rgb(255 255 255 / 0.08)"
  hairline-frame: "rgb(255 255 255 / 0.09)"
  hairline-control: "rgb(255 255 255 / 0.12)"
  pill-white: "#ffffff"
  pill-white-hover: "#e6e6e6"
  pill-ink: "#141414"
  app-ground: "#131211"
  app-surface: "#1a1917"
  app-sunken: "#0f0e0d"
  app-ink: "#ede8de"
  app-muted: "#a9a296"
  app-faint: "#8f887b"
  app-border: "rgb(237 232 222 / 0.1)"
typography:
  display:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(2.6rem, 5.4vw, 4.75rem)"
    fontWeight: 400
    lineHeight: 1.02
    letterSpacing: "-0.045em"
  headline:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(2.25rem, 4.6vw, 3.75rem)"
    fontWeight: 400
    lineHeight: 1.02
    letterSpacing: "-0.045em"
  title:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 500
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  card-heading:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.02em"
  lead:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.55
  body:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.4
  mono:
    fontFamily: "Geist Mono, ui-monospace, monospace"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.6
rounded:
  tag: "6px"
  panel: "0.7rem"
  card: "0.9rem"
  request: "18px"
  stage: "22px"
  console: "24px"
  pill: "9999px"
spacing:
  gutter: "20px"
  gutter-wide: "32px"
  container: "1200px"
  card: "24px"
  head-gap: "56px"
  head-gap-wide: "80px"
  section: "96px"
  section-wide: "144px"
components:
  button-primary:
    backgroundColor: "{colors.pill-white}"
    textColor: "{colors.pill-ink}"
    rounded: "{rounded.pill}"
    padding: "0 20px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.pill-white-hover}"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 20px"
    height: "44px"
  button-decision:
    backgroundColor: "{colors.mint-decision}"
    textColor: "{colors.mint-decision-ink}"
    rounded: "{rounded.pill}"
    padding: "0 24px"
    height: "44px"
  request-card:
    backgroundColor: "{colors.app-surface}"
    textColor: "{colors.app-ink}"
    rounded: "{rounded.request}"
    padding: "24px"
  console:
    backgroundColor: "{colors.ground-console}"
    textColor: "{colors.ink}"
    rounded: "{rounded.console}"
  stage:
    backgroundColor: "{colors.ground-stage}"
    rounded: "{rounded.stage}"
  chip-planned:
    backgroundColor: "transparent"
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.pill}"
    padding: "4px 12px"
---

# Design System: TEND

## Overview

**Creative North Star: "The Lit Ledger"**

TEND's public world is a dark, quiet room in which the product itself is the only thing lit. Two near-black grounds alternate section by section, type is white and set large, light and tight, and the proof is never drawn: it is the app's own request card, Activity log and screenshots, shown in the app's own dark tokens inside the site. Everything that is measured sits on one grid and is separated by hairlines rather than boxes.

Colour is held back until something is decided. One family of muted mint marks the decision: the "Allow once" answer, a row that ran, a verified integration, the chain mark. Amber and clay appear only beside a word, as the ask and never verdicts. Depth is soft and deep (long low-opacity drop shadows under floating panels, a faint wash of light from above), never glossy.

Motion is sparse and causal: a request rises in once, a decision settles, the strip of product cards drifts slowly. Under reduced motion everything is instant.

**Key Characteristics:**
- Two alternating near-black grounds (#181818 / #131313) instead of rules between sections.
- Real product screens in the app's own dark theme, framed by 1px white hairlines at 8–9% opacity.
- Large light sans headlines (weight 400, -0.045em) over 65–75% white running text.
- One muted mint for the decision; status always said in a word with a dot beside it.
- White pill as the single primary action; a hairline pill beside it.

## Colors

A near-monochrome charcoal palette with one quiet mint and two muted verdict tones, each used only beside a word.

### Primary
- **Ledger Mint** (#5fb892): the site's accent. The brand mark, a "Ran once" outcome and its dot, the "Allow" verdict dot, verified checkmarks, the travelling dot on a flow line, focus rings across the site (`--ring`).
- **Decision Mint** (#8dbba5): the app's own dark-theme primary, seen only inside embedded app screens: the "Allow once" button fill (with #0e1813 text) and the app's focus ring.

### Secondary
- **Ask Amber** (#d9a55b): the "Ask me first" verdict dot and the beta badge. Never a fill larger than a badge.
- **Never Clay** (#d9806a): the "Never" verdict dot, "Blocked by a rule" outcome dot, errors.

### Neutral
- **Base Ground** (#181818): the page, the hero room, base-tone sections, the sticky nav (at 90% with blur).
- **Deep Ground** (#131313): the alternating deep-tone sections (the verdict ledger, What you control).
- **Console Ground** (#141414) and **Stage Ground** (#151515): the frames that hold product: the approvals console, terminals, screenshot stages.
- **Surface** (#1d1d1d), **Cell** (#1a1a1a), **Raised** (#242424): cards, grid cells, popovers on the site.
- **Ink** (#ededed) with **Muted Ink** (#a3a3a3): text. Running text is Ink at 65–75% opacity; meta at 45–55%.
- **Hairline** (rgb(255 255 255 / 0.08)), **Frame Hairline** (/0.09), **Control Hairline** (/0.12): section rules, frames around product, outlined pills.
- **App Dark set** (#131211 ground, #1a1917 surface, #0f0e0d sunken, #ede8de ink, #a9a296 / #8f887b muted): the app's warm-dark tokens, applied only inside an embedded app screen (`.mk .ui-next[data-theme="dark"]`). Do not use them for site chrome.

### Named Rules
**The Decision Is the Colour Rule.** Mint appears where something was decided or proven (allowed, ran, verified, the mark). It never decorates a heading, background or section.

**The Word First Rule.** A verdict or outcome colour is always a small dot (6–8px) next to the word it means. Colour never carries a status alone.

**The Two Grounds Rule.** Sections alternate between #181818 and #131313; a hairline section border is the exception, not the separator.

## Typography

**Display Font:** Geist (with ui-sans-serif, system-ui)
**Body Font:** Geist
**Label/Mono Font:** Geist Mono, for commands, request IDs, hashes and terminal text.

**Character:** One sans family, set large and light at the top and small and precise in the product. Contrast comes from size and weight, never from a second display face.

### Hierarchy
- **Display** (400, clamp(2.6rem, 5.4vw, 4.75rem), 1.02, -0.045em, balanced): the hero headline (max ~13ch) and the closing.
- **Headline** (400, clamp(2.25rem, 4.6vw, 3.75rem), 1.02): section titles, max 15–17ch, title left and its one sentence right, aligned to the last line.
- **Title** (500, 22–24px, -0.02em): card captions in the product strip, ledger verdict words.
- **Card heading** (600, 1.25rem, 1.3): the request sentence inside the app's request card.
- **Lead** (400, 17px → 18–19px at md, 1.5–1.55, white at 65–75%): the sentence under a headline, max 38–46ch.
- **Body** (400, 15–16px, 1.45–1.55): captions and list text, max 42ch.
- **Label** (400–500, 12–13px): console headers, group labels, meta. Sentence case.
- **Mono** (Geist Mono, 11–14px): exact commands, IDs, hashes, terminal lines; tabular figures for times.

### Named Rules
**The Light Headline Rule.** Site headlines are weight 400 with -0.045em tracking and balanced wrapping; weight comes back (500–600) only for small titles and the app's own UI.

**The Sentence Case Rule.** No uppercase tracked labels and no small label above a heading; a section opens with its headline.

## Layout

A 1200px container with a 20px gutter (32px from 640px). Sections are generous: 96px vertical padding, 144px from 768px; heads sit 56–80px above their content. From 1024px the hero and section heads use a 12-column grid (hero: 5 columns of words, 7 of console; heads: 7 title, 5 sentence, bottom-aligned). Measured content uses fixed columns: the Activity strip (3.25rem time · 8.5rem agent · flexible request · outcome · 5.5rem hash) and the verdict ledger (14rem verdict · flexible text · 16rem example) keep the verdict in a fixed column. On a phone, columns stack, the console goes full width, and secondary columns fold into a mono line under the row. The product strip runs edge to edge (cards 84vw, max 560px) from the text's left edge. Touch targets are at least 44px on coarse pointers.

## Elevation & Depth

Depth is tonal first: grounds step from #131313 to #242424 and frames are hairlines. Floating product (the console, app panels, layered screenshots) takes long, soft, low drop shadows that read as distance in a dark room, plus a faint white wash from above on stages and the hero. There are no glossy glows, no coloured drop shadows, and no hard offsets.

### Shadow Vocabulary
- **Console** (`box-shadow: 0 40px 90px -40px rgb(0 0 0 / 0.95), 0 12px 28px -14px rgb(0 0 0 / 0.6)`): the approvals console.
- **Panel** (`box-shadow: 0 30px 80px -40px rgb(0 0 0 / 0.8)`): app panels and terminals.
- **Float** (`box-shadow: 0 28px 56px -20px rgb(0 0 0 / 0.95), 0 8px 20px -8px rgb(0 0 0 / 0.7)`): a screenshot layered over another on a stage.
- **Card lift** (`box-shadow: 0 10px 24px -14px rgb(0 0 0 / 0.8)`): the request card inside the console.

### Named Rules
**The Lit Room Rule.** Light comes from above (a radial white wash at 3–9%), and the room darkens toward its corners. Nothing emits light of its own.

## Shapes

Corners grow with scale: 6px for tags, ~11px for app panels and screenshot frames, ~14px for grid groups and cards, 18px for the request card, 22px for stages, 24px for the console. Every action is a full pill. Frames are 1px hairlines; planned (not yet verified) items use a dashed hairline pill. Lucide line icons at 1.6–2 stroke sit in 32px hairline tiles where needed.

## Components

### Buttons
- **Shape:** full pill (9999px), 44px tall at large size, 36px default (44px on touch).
- **Primary:** white pill with #141414 text, 15px medium, a chevron that nudges 2px right on hover; hover #e6e6e6. One per view.
- **Quiet:** transparent pill with a 12% white hairline; hover fills white at 6%.
- **Decision (inside the app):** the app's "Allow once" in Decision Mint; "Don't allow" as the app's secondary.
- **Press:** every site control scales to 0.97 on press over 160ms.
- **Text link:** 15px medium at 85% white with an arrow that moves 4px on hover; the one link style of section ends.

### Chips
- **Status chip:** dot plus word, 12.5–13px; mint for ran/allowed, clay for blocked, 35% white for declined.
- **Planned chip:** dashed 16% white pill, 13.5px muted text.
- **Example tag:** 6px corner, hairline, 11px muted, marks invented data in a screen header.

### Cards / Containers
- **Console:** #141414, 24px corners, 9% hairline, Console shadow; a 13px header (mark, label, "Sample workspace · N waiting"), the app's dark request card, then the Activity strip.
- **Stage:** #151515, 22px corners, a wash from above, real screenshot crops in ~11px frames, edges fading into the stage.
- **Grid group:** 1px gaps on a 9% white backing, cells #1a1a1a, 24–28px padding.

### Navigation
Sticky 64px bar on #181818 at 90% with backdrop blur, hairline appearing only when a menu is open. 14px links at 80% white in 32px pill hit areas; sign-in as a quiet pill, create as the white pill. A 36px beta strip above it on #141414. Under 1024px a 44px menu button opens a drawer, and the bar tucks away on scroll.

### Approvals Console (signature)
The homepage's working inbox: the app's RequestCardView rendered in the app's dark tokens, queued requests shown as the inset edges of cards stacked 9px apart behind it, and an Activity strip whose new row settles from a mint tint to the ground. Each row carries a 7-character mono hash of the row before it. Motion: a request rises in once (420ms, cubic-bezier(0.16, 1, 0.3, 1), 10px and 2px blur); a written row fades its tint over 1.6s. Reduced motion: none.

### Verdict Ledger (signature)
Allow / Ask me first / Never as rows of one grid between hairlines: dot and 24px word in a fixed 14rem column, what it does in 17px at 75%, the sample action right-aligned in 14px.

## Do's and Don'ts

### Do:
- **Do** show the product with its own components or screenshots in the app's dark tokens, labelled as a sample workspace.
- **Do** alternate #181818 and #131313 between sections and keep 96–144px of vertical room.
- **Do** keep mint for decisions and proof, and put every verdict colour beside its word as a 6–8px dot.
- **Do** set headlines at weight 400, -0.045em, balanced, with running text at 65–75% white.
- **Do** frame product in 1px hairlines (8–12% white) and float it with the long soft shadows above.
- **Do** give every motion a reduced-motion path that is instant.

### Don't:
- **Don't** draw or invent dashboards, logos, customers or endorsements; a neutral icon stands in where no brand mark exists.
- **Don't** add uppercase tracked labels or kicker lines above headings.
- **Don't** use mint, amber or clay as a section background or a heading colour; mint may only tint light, as the 5% wash on the hero and closing room's floor does.
- **Don't** use neon or saturated accents; emphasis comes from size, weight and light from above.
- **Don't** use the app's warm-dark tokens (#131211, #ede8de) for site chrome; they belong inside embedded app screens.
- **Don't** use hard offset shadows or coloured shadows.
