# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Teams that run AI agents (for example Claude Code or agents built with an SDK) and need to stay in control of what those agents are allowed to do. They connect an agent, decide which actions it may take, and answer the requests that wait for a person.

## Product Purpose
TEND sits between an agent and its tools. Every action an agent asks for is checked against the owner's rules before the tool runs. Success is that a person can see, allow or refuse each sensitive action, and later show what happened.

## Positioning
TEND checks every agent action first. A rule can allow an action, hold it for a person, or never allow it. A held request waits with its exact text until it is allowed once or declined, and every request and decision is recorded in a log whose entries are chained to the one before.

## Operating Context
Used in a web app (Agents, Rules, Approvals, Activity, Checks) and from agent integrations such as hooks, adapters and an MCP proxy. Approvals can be answered on a phone. The product is in a public beta and is shown with a sample workspace of fictional data.

## Capabilities and Constraints
Confirmed in the repository and its screens: one key per agent, revocable on its own; rules per action (allow, ask first, never); one-time approvals for exactly the request shown; an Activity log; Checks that show what TEND itself could confirm, one claim at a time. Open decisions: none recorded here.

## Brand Commitments
- A dark palette with a restrained muted-green accent: black and white with one quiet accent, no neon.
- Real product screens as proof: TEND's own interface (sample workspace) rather than drawn or invented dashboards.

## Evidence on Hand
- Real screenshots of the app in `public/screens/`, taken in a sample workspace with fictional data.
- A verification report from TEND's own test suite (`src/lib/verification-report.json`), which is internal testing.
- Absent, so future work must not invent them: customer names or logos, testimonials, partnerships, endorsements, and independent certification.

## Product Principles
1. Show the real product. Proof is TEND's own screens, not illustrations of what it might look like.
2. The person decides. Every design choice keeps the allow, ask or never decision, and the exact request, clear and in front.
3. Say only what the product does. Copy and visuals stay within what the product and its documents support.
4. Quiet over loud. The dark, restrained identity stays; emphasis comes from clarity, not effects.
