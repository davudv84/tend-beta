# Film 001 "Word for Word": treatment, script, shot list

## Treatment (one paragraph)

People ask in intentions. Agents act in exact words. The film shows that gap literally: a sentence a person typed rewrites itself, letter by letter, into the literal tool call an agent would send. One thin sage line, the checkpoint, stands in the frame. Requests slide toward it. One stops and becomes a real "Blocked" row in TEND. One stops, waits, becomes the real approval card with "The exact request" word for word, is allowed once, and becomes a real Activity row that ran once. One passes straight through, and the line opens into the ledger. At the end the line sits between "Your agents ask." and "You decide.", then folds into the TEND mark: the frame (the boundary) and the square (a request) passing through it.

Two typefaces carry the idea: Geist for what a person says, Geist Mono for what an agent sends. Every product shot is entered by a match cut from the mono string to the same words in the real UI, so the film never cuts away from the words.

## Final VO script (as performed)

ElevenLabs `eleven_v3`, voice "Lily" (`pFZP5JQG7iQjIQuC4Bku`, an ElevenLabs default voice), stability 0.5, similarity 0.75, speed 0.92. Bracketed audio tags are performance direction for the model and are not spoken.

```
[thoughtfully] You ask in intentions. [short pause] [softly] Agents act in exact words.
[calm] Tend holds it here, before anything runs.
Some words never become actions.
Some wait for you. Exactly as written.
Allow it once, [short pause] it runs once.
Everything you've allowed goes straight through.
And every word is kept.
[warmly] Your agents ask. [pause] You decide.
```

Pronunciation: TEND is said as the ordinary word "tend" (/tɛnd/), written "Tend" in the TTS text so it is not spelled out as letters. The first script had "it stops at Tend"; transcription heard "attend", and "Tend stops" was heard as "Ten stops". The line was rewritten so "Tend" starts the sentence and is followed by a vowel-free consonant cluster ("Tend holds"), which every later take transcribed correctly.

Lines 0 to 9 come from take A, lines 10 and 11 from take B (chosen by measured clarity and pitch contour; see 03-decision-log.md).

## Shot list (16:9 master; 9:16 is recomposed from the same timeline)

| Time (s) | Shot | On screen | VO | Sound |
|---|---|---|---|---|
| 0.0 to 3.5 | 1 Hook | "YOU ASK" / "Clean up the old test data" with a caret; the period types at 0.5, Enter at 1.0. Slow push. | "You ask in intentions." (1.2) | key, enter, room tone |
| 3.5 to 6.2 | 2 Rewrite | Letters drop out and mono letters rise in: "Drop table orders_staging". Label becomes "YOUR AGENT SENDS". | "Agents act in exact words." (4.0) | metal sorts, one per other letter |
| 6.2 to 11.1 | 3 The line | Sage line draws, "TEND" at its top. The call slides and hard-stops at the line (7.8), with a small recoil. | "Tend holds it here, before anything runs." (8.2) | latch, low pressure bed |
| 11.1 to 14.4 | 4 Never | Match cut: the string is the same words in the real Decision-history row; pull back to the row: Blocked, "Calls to "drop_table" through "delete" are blocked". | "Some words never become actions." (11.6) | felt thud |
| 14.4 to 18.2 | 5a Ask | "Ship my fix." typed, rewrites to "git push origin feature/discount-codes", slides, stops at the line. | "Some wait for you." (17.0) | typing, sorts, latch |
| 18.2 to 21.3 | 5b Exact request | Match cut into the real approval card's exact-request box; pull back to the card. Pointer moves to "Allow once" (real hover state), clicks at 20.85. | "Exactly as written." (18.95) "Allow it once," (20.7) | press, release |
| 21.3 to 24.3 | 5c Ran once | Match cut on "git push origin" into the real Activity row; push in to "Ran · Needs approval → Approved → Ran". | "it runs once." (21.9) | |
| 24.3 to 26.5 | 6 Allow | "Look up order #48213." rises, rewrites to mono, accelerates and passes straight through the line. | "Everything you've allowed goes straight through." (25.0) | sorts, air pass on the crossing |
| 26.5 to 32.7 | 7 Ledger | The line opens into the real Activity row "Look up order #48213 · Ran · Allowed → Ran", then pulls back to the whole Activity page. | "And every word is kept." (29.2) | pen stroke after the line |
| 32.7 to 37.1 | 8a Tagline | Line centred; "Your agents ask." left, "You decide." right (9:16: above / below). | (33.5) (35.3) | |
| 37.1 to 42.0 | 8b Mark | The line becomes the mark's left edge, arms draw, the request square drops in, exit stroke draws; mark slides left, "TEND" wordmark, "tendhq.dev". | | square lands, signature tone |

Every product shot carries "Real TEND interface · sample data" (bottom right).

## 9:16 recomposition

The checkpoint becomes horizontal (y = 1240 of 1920) and requests move down onto it. Each product shot is re-cropped instead of shrunk: the Decision row shows Action and Decision only, the card shows its left 430 CSS px (title, exact request, buttons), the Activity rows show Action and Decision, and the ledger shows Time/Agent/Action/Decision. The end tagline stacks above and below the line; the lockup stacks the mark over the wordmark.
