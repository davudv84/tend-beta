# Security claims on the site: claim, evidence, status

Checked against the code at the commit that introduced this file. "Corrected" means the copy was changed in `src/i18n/en.ts`, `src/i18n/de.ts`
or `src/components/marketing/compare-data.ts`. Line numbers refer to the files at that commit.

| Claim (as it reads now) | Evidence | Status |
|---|---|---|
| An allowed call runs at most once; an approval is spent once | `en.ts:854`, `en.ts:869`, `en.ts:883` ("At most once, not exactly once"); atomic spend in `src/server/repo.ts` | Supported. Was "exactly once" at `en.ts:585` and `en.ts:1249`: corrected |
| TEND's built-in payment tool (`pay_invoice`) cannot be set to Allow | `src/server/policy.ts:39` (`NEVER_AUTOMATIC` lists only `pay_invoice`), enforced at `policy.ts:193,198,317` | Supported for that tool only. Was "a payment tool can never be set to allow" (`en.ts:723`, `compare-data.ts:52,69`): corrected. A customer's own tools follow their policy (comment at `policy.ts:34-37`) |
| Spending always needs approval (policy editor, guided setup) | Same lock; the editor lists only catalog tools | Reworded to "the built-in payment tool" (`en.ts:151,646,1353,1564,2745`) |
| Claude Code hooks "verified" | `src/lib/verification-report.json`: the `claudeCode` entry's label is the MCP proxy path (`claude -p --bare`, proxy as only MCP server). Hooks: `docs/assistant-integrations.md:22` (`npm run e2e:claude-hooks`, `e2e:claude-coverage`, `e2e:claude-managed`) | Corrected to "tested end to end, not part of the seven scenarios" (`compare-data.ts:58`, integrations item `claudeCode`) |
| 13 integrations verified, 7 scenarios each | `verification-report.json`: 13 entries with status `verified` (claude, openaiCompatible, openai, claudeCode, mcp, http, ollama, langchain, langgraph, mastra, pydanticAi, autogen, crewai) | Supported |
| Cursor and Cline work through the MCP proxy | `verification-report.json`: `cursor`, `cline`, `hermes`, `openclaw` are `blocked` (never run with the real product); `docs/assistant-integrations.md` ("Cursor:" bullet) | Corrected: "not yet tested with the real product" (`en.ts:918` area) |
| "any OpenAI-compatible API" | Verified only against Anthropic's compatible endpoint and Ollama; `openaiApi`, `gemini`, `mistral`, `groq` are `blocked` | Corrected (docs page "Ways to connect", integration item `openaiCompatible`) |
| "Any MCP host and any MCP server" | Verified with Claude Code and the example notes server only | Corrected to "an MCP host ... verified with Claude Code" |
| Every tool call "stops at TEND" / "blocks" (how it works, home, closing) | SDK, hooks and MCP proxy are cooperative: TEND decides, the integration enforces (`en.ts` `modes` block, `docs/assistant-integrations.md` "Where TEND cannot guarantee anything"). Only gateway tools are run by TEND (`docs/gateway.md`) | Corrected: "asks TEND first", "your integration runs it only if TEND allows it", "only gateway tools are run by TEND itself" |
| "Nothing runs without asking you" (guided setup, hook coverage, enforce mode) | Holds for calls that reach TEND only | Corrected: "Nothing that reaches TEND ..." |
| Roles: owner, admin, operator, viewer | `src/server/rbac.ts:11-15`, `src/server/members.ts`, `src/app/api/v1/members/route.ts`; no UI (`en.ts` settings `accountSub`) | Supported. Copy that said "no roles" / "one shared role" (old `en.ts:1012,1044,1257`) corrected: roles exist, managed through the API |
| Per-user two-step sign-in (TOTP) | `src/server/mfa.ts`, `src/server/signin.ts`; settings page; a workspace cannot require it (`en.ts:877`) | Supported as "optional, per person". "No two-factor" in `en.ts:1257` corrected |
| No single sign-on | no SSO code in `src/server` | Supported |
| Fails closed if TEND is unreachable | `en.ts:854,866`; e2e in `docs/assistant-integrations.md` | Supported for hooks (`onFailure: "block"`) and the gateway; for a plain SDK, only if the integration treats an error as a no |
| Hash-chained, tamper-evident log | `docs/audit.md`; `src/server` audit chain; "a kept checkpoint catches a rewrite" (`compare-data.ts`) | Supported with the stated checkpoint caveat (not re-verified here) |
| No independent security review yet | `compare-data.ts:40`, `en.ts` "Young" item | Supported (honest statement) |

Not re-verified in this pass: the benchmark and competitor facts in `compare-data.ts` (sources and dates are listed there), and the
protocol-level claims in `docs/security-limitations.md`.
