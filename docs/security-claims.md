# Security claims on the site: claim, evidence, status

Checked against the code at the commit that introduced this file. "Corrected" means the copy was changed in `src/i18n/en.ts`, `src/i18n/de.ts`
or `src/components/marketing/compare-data.ts`. Claims are cited by i18n key or exact string, not line number, because the dictionaries change often.

| Claim (as it reads now) | Evidence | Status |
|---|---|---|
| An allowed call runs at most once; an approval is spent once | i18n keys `front.pages.how.failBody`, `front.pages.security.doesItems` ("Runs each call at most once") and `weakerItems` ("At most once, not exactly once"); atomic spend in `src/server/repo.ts` | Supported. Was "exactly once" in `home` body ("then runs each one exactly once") and the `trust.does` list: corrected |
| TEND's built-in payment tool (`pay_invoice`) cannot be set to Allow | `src/server/policy.ts:39` (`NEVER_AUTOMATIC` lists only `pay_invoice`), enforced at `policy.ts:193,198,317` | Supported for that tool only. Was "a payment tool can never be set to allow" (the `a` entry of the rules product page, and `spend` and `TEND_STANDOUT` in `compare-data.ts`): corrected. A customer's own tools follow their policy (comment at `policy.ts:34-37`) |
| Spending always needs approval (policy editor, guided setup) | Same lock; the editor lists only catalog tools | Reworded to "the built-in payment tool" (keys `spend_requires_approval`, `spend-locked`, `spendLocked`, the guided-setup safety list, and the gateway tools note) |
| Claude Code hooks "verified" | `src/lib/verification-report.json`: the `claudeCode` entry's label is the MCP proxy path (`claude -p --bare`, proxy as only MCP server). Hooks: `docs/assistant-integrations.md:22` (`npm run e2e:claude-hooks`, `e2e:claude-coverage`, `e2e:claude-managed`) | Corrected to "tested end to end, not part of the seven scenarios" (`compare-data.ts` `claudeCode`, integrations item `claudeCode`) |
| 13 integrations verified, 7 scenarios each | `verification-report.json`: 13 entries with status `verified` (claude, openaiCompatible, openai, claudeCode, mcp, http, ollama, langchain, langgraph, mastra, pydanticAi, autogen, crewai) | Supported |
| Cursor and Cline work through the MCP proxy | `verification-report.json`: `cursor`, `cline`, `hermes`, `openclaw` are `blocked` (never run with the real product); `docs/assistant-integrations.md` ("Cursor:" bullet) | Corrected: "not yet tested with the real product" (`front.pages.docs` "Ways to connect" list) |
| "any OpenAI-compatible API" | Verified only against Anthropic's compatible endpoint and Ollama; `openaiApi`, `gemini`, `mistral`, `groq` are `blocked` | Corrected (docs page "Ways to connect", integration item `openaiCompatible`) |
| "Any MCP host and any MCP server" | Verified with Claude Code and the example notes server only | Corrected to "an MCP host ... verified with Claude Code" |
| Every tool call "stops at TEND" / "blocks" (how it works, home, closing) | SDK, hooks and MCP proxy are cooperative: TEND decides, the integration enforces (`en.ts` `modes` block, `docs/assistant-integrations.md` "Where TEND cannot guarantee anything"). Only gateway tools are run by TEND (`docs/gateway.md`) | Corrected: "asks TEND first", "your integration runs it only if TEND allows it", "only gateway tools are run by TEND itself" |
| "Nothing runs without asking you" (guided setup, hook coverage, enforce mode) | Holds for calls that reach TEND only | Corrected: "Nothing that reaches TEND ..." |
| Roles: owner, admin, operator, viewer | `src/server/rbac.ts:11-15`, `src/server/members.ts`, `src/app/api/v1/members/route.ts`; no UI (`en.ts` settings `accountSub`) | Supported. Copy that said "no roles" / "one shared role" (old strings "one shared role", "no single sign-on, no roles", "Offer SSO, roles or two-factor sign-in yet") corrected: roles exist, managed through the API |
| Per-user two-step sign-in (TOTP) | `src/server/mfa.ts`, `src/server/signin.ts`; settings page; a workspace cannot require it (`weakerItems`, "No single sign-on yet") | Supported as "optional, per person". the "no two-factor" line in the "What it doesn't do" list corrected |
| No single sign-on | no SSO code in `src/server` | Supported |
| Fails closed if TEND is unreachable | `front.pages.how.failBody` and `front.pages.security.doesItems` ("Fails closed"); e2e in `docs/assistant-integrations.md` | Supported for hooks (`onFailure: "block"`) and the gateway; for a plain SDK, only if the integration treats an error as a no |
| Hash-chained, tamper-evident log | `docs/audit.md`; `src/server` audit chain; "a kept checkpoint catches a rewrite" (`compare-data.ts`) | Supported with the stated checkpoint caveat (not re-verified here) |
| No independent security review yet | `compare-data.ts` `status`, `en.ts` "Young" item | Supported (honest statement) |

Not re-verified in this pass: the benchmark and competitor facts in `compare-data.ts` (sources and dates are listed there), and the
protocol-level claims in `docs/security-limitations.md`.
