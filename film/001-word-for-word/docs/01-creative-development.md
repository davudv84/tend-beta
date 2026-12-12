# TEND Film 001: creative development

## What I found in the product (the material the film is made of)

- TEND sits between an agent and its tools. Every tool call is checked against rules before it runs. Three answers: **Allow**, **Ask me first**, **Never**.
- When it asks, the person sees **"The exact request"**, word for word, in a dark box, with the rule that held it. **Allow once** runs that exact request one time.
- Activity: "What your agents asked for, and what happened. **Nothing is summarized away.**" Append-only, hash-chained log.
- Real sample states already in the product: `Drop table orders_staging` (Blocked), `git push origin feature/discount-codes` (Needs approval, Approved, Ran), `cat ~/.ssh/id_ed25519` (Blocked), `Look up order #48213`.
- Site tagline: "Your AI agents ask. You decide." Site line: "An agent can do anything its tools can do."
- Brand: graphite `#11100e`, cream `#ece5d6`, sage `#a9c2a0` (the green that reads on black), clay `#d98068` for Blocked, Geist and Geist Mono. Dusk valley photograph on the site.

The detail that is most specifically TEND, and that no competitor film would think to dramatise: **the request is shown word for word.** Agents act in exact strings. TEND makes a person read the exact string before it becomes an action.

## Territories (developed privately before choosing)

### A. "The Last Frame Before"
Every irreversible action has a final instant before it happens. The film is built from freeze-frames of moments just before something can't be undone (a glass leaving a table, a door closing, a key turning) and ends on an agent's command frozen the same way.
- Originality 6: the "frozen instant" is a familiar trope. Comprehension 7. Tension 8. Relevance to TEND 5: any safety product could use it. Authenticity 4: needs stock or generated live action. Feasibility 4. Memorability 6.
- Rejected: beautiful but generic, and it pushes the real product to the end as an appendix.

### B. "Capability is not authority" (the valet key)
An agent holds a full key ring because it holds every tool. A car's valet key opens the door but not the trunk. The film shows keys as tools and TEND as the cut of the key.
- Originality 6. Comprehension 6: needs a translation step from metaphor to product. Tension 4. Relevance 6. Authenticity 5. Feasibility 6. Memorability 6.
- Rejected: key and lock imagery drifts toward the shield-and-padlock vocabulary the brief bans, and the metaphor sits between the viewer and the product.

### C. "A day in the ledger"
One agent's day, told only by its log: 25 actions ran without asking, 6 were blocked, one waited. Pure data, read like a diary.
- Originality 7. Comprehension 6: logs are dry to non-builders. Tension 5. Relevance 8. Authenticity 9. Feasibility 8. Memorability 5.
- Kept as a component: the log becomes the film's closing image, not its whole idea.

### D. "Exactly once"
Permission that cannot be reused: an approval is consumed the moment it's used, like a ticket punched. Built around the product's "runs each one exactly once".
- Originality 7. Comprehension 5: the value of single use needs explaining. Tension 5. Relevance 9. Authenticity 8. Feasibility 7. Memorability 6.
- Kept as a story beat ("Allow it once, it runs once"), and a natural premise for a later film in the series.

### E. "Word for Word" (selected)
**People ask in intentions. Agents act in exact words.** The film opens on a harmless human sentence, "Clean up the old test data.", and lets it rewrite itself, letter by letter, into what the agent actually sends: `Drop table orders_staging`. That exact string travels toward execution and stops at a single line. TEND is that line. Then the camera pulls back and the same string, same words, same place in the frame, is revealed sitting inside the real TEND interface: the Activity row that blocked it, the approval card that holds `git push origin feature/discount-codes` until a person allows it once.
- Originality 9: the transformation from human phrasing into machine phrasing is the hook, and it is something every builder has felt and nobody has filmed. Comprehension 9: you can follow it muted, it reads like a sentence. Tension 8: the moment a polite request becomes a destructive command is a small shock. Relevance 10: "the exact request, word for word" is TEND's own design principle. Authenticity 10: every machine string is real product data and the reveals are real captures. Feasibility 8: typographic, built in code, real captures. Memorability 9: "the sentence that turned into a command".

## Why E
It puts the idea and the product in the same object. The thing the film is about (an exact string) is also the thing the interface shows (the exact request), so the product reveal is a match cut, not a pasted mockup. It is specific: a competitor could not reuse it without copying TEND's core UI principle. It works muted (the sentences are the story) and gains meaning with the voice (the voice says what the text can't: intention versus exactness). It resolves itself: the film ends where the human sentence and the exact command sit together in the log, with a decision between them.

It also gives the series a language: **one sentence, one line, the real product.** Film 002 could be "Exactly Once", 003 "Never".

## The central device
**The line.** A single 2 px vertical rule in TEND sage. Everything left of it is intention and request; everything right of it would be action. Text moves toward it and stops. It is drawn once and never decorated: no glow, no shield, no particles. It is the "checkpoint between your AI agent and what it is able to do" (README) made literal.

## Two typefaces, two speakers
- The person speaks in **Geist** (the brand sans), cream, sentence case, slightly warm.
- The agent speaks in **Geist Mono**, the same mono the product uses for requests.
The transformation is a change of typeface as much as of words. No other typography is needed.

## Rejected-on-purpose
No cursor demos, no device mockup, no logo bumper, no gradients, no "AI is changing everything" claim, no fearmongering about rogue AI. The shock is small and true: a reasonable request became an exact, destructive one.
