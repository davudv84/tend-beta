# Threat model

What TEND defends, against whom, where the trust boundaries are, and which test shows each mitigation. The site page `/threat-model`
(`src/i18n/en.ts`, `front.pages.threatModel`) is the short version of this file. The November 2026 code review
(`docs/security-review-2026-11.md`) is the origin; this file is kept current with the claims in `docs/security-claims.md`.

Status words: **Tested** = a named test or CI step exercises it. **UNVERIFIED** = stated by the code or docs, no test found.

## Read this first: who enforces

> **Sections below describe the hardened build (PR #3, not merged).** Production (main @ e8678bb) does not have: roles per route, two-step sign-in, the experimental-page gate, row-level security, the start-up isolation self-test, the deployment check, or security alerts. Rows marked (hardened build) are not true in production until #3 is merged and deployed.

TEND **decides**; whether the decision is **enforced** depends on the integration.

| Mode | Integrations | Who stops the action |
|---|---|---|
| Cooperative | The JavaScript SDK (`public/sdk/tend.mjs`, `guardTool`, `gate.run`), the coding-assistant hooks (`tend-hooks.mjs`), the MCP proxy (`examples/mcp-proxy`), the Python gate (`examples/python/tend_gate.py`), the HTTP API | The integration. TEND answers allow, hold or refuse; the integration has to act on the answer. An agent or host that skips the call, removes the hook, or holds the tool's real credentials acts without TEND, and TEND does not see it. |
| Enforced by TEND | The gateway's 8 built-in tools: `pay_invoice`, `test_ping`, `list_notes`, `read_note`, `write_note`, `read_test_file`, `write_test_file`, `delete_test_file` (`TOOLS` in `src/server/gateway.ts:430`) | TEND itself: it holds the credential and runs the tool only after an authorization is spent (`src/server/gateway.ts`, `docs/gateway.md`). These are demonstration tools; the payments API is fake. |

There is no universal enforcement. For real protection the tool's credential must live behind TEND or in a service that requires TEND's
approval (`docs/security-limitations.md`, first item of "What it does not do").

## Assets

| Asset | Why it matters | Where it lives |
|---|---|---|
| Authorization decisions and approvals | An approval lets one exact action run once | `authorizations`, `reviews` tables; `src/server/authz.ts` |
| Agent keys (`tend_sk_...`) | Identify an agent | Stored as hashes (`src/server/agent-auth.ts`) |
| Operator sessions, admin token, two-step secrets | Approve, change rules, manage members | `src/server/session.ts`, `mfa.ts`; secrets only as names in `docs/deployment-checklist.md` |
| Gateway credentials | Run real tools | Server environment, read at execution time (`docs/gateway.md`, "Credential isolation") |
| Each tenant's workspace data | Rules, requests, activity | PostgreSQL with row-level security (hardened build) (`docs/database-roles.md`) |
| The audit log | Evidence of what was asked and decided | Append-only, hash-chained (`src/server/audit-chain.ts`, `docs/audit.md`) |

## Actors

| Actor | Trust |
|---|---|
| Agent (model plus its code) | Untrusted: may be prompt-injected, buggy or hostile |
| Operator / approver | Trusted with their role. Anyone with operator role or higher can approve; there is no two-person rule (`src/server/rbac.ts:11-15`) |
| Other tenant | Untrusted towards your workspace |
| Network attacker, cross-site page | Untrusted |
| TEND operator (whoever runs the server and database) | Trusted; can read and rewrite the database |
| Upstream tool or MCP server | Trusted to honour idempotency keys; its tool descriptions are not inspected |

## Trust boundaries

```
agent process --(agent key)--> TEND server --(gateway credential, gateway tools only)--> tool / upstream
 untrusted                       trusted                                                  trusted to honour idempotency keys
operator browser --(session cookie, same-site)--> TEND server --(restricted DB login, RLS)--> PostgreSQL
```

1. **Agent to TEND.** The agent can ask for anything. A decision is made server-side from the stored policy (deny by default). In cooperative
   modes TEND cannot make the agent comply.
2. **TEND to tool.** Only the gateway crosses it. Anyone who can read the TEND server's environment holds the gateway credentials.
3. **Operator to TEND.** Session cookie plus origin checks; the operator sees requests but not tokens or credentials.
4. **TEND to database.** (hardened build) The runtime login is a restricted role without ownership or BYPASSRLS; start-up refuses otherwise in production
   (`docs/database-roles.md`).

## Threats, mitigations, evidence

| # | Threat | Mitigation | Test or check | Applies to |
|---|---|---|---|---|
| T1 | Agent runs an action without approval | Policy evaluated server-side; unlisted tool is refused; approval bound to the exact agent, tool, action, resource and detail | `src/server/authz.test.ts`, `src/server/policy.test.ts`, `npm run e2e:authz`, `npm run e2e:enforcement` | TEND's decision, all modes. **Enforcement only on the gateway tools; elsewhere the integration must honour it.** |
| T2 | Changed request after approval | Fingerprint mismatch refused; three attempts revoke the approval | `authz.test.ts`, `src/server/gateway.test.ts` | All modes (decision); gateway (execution) |
| T3 | Replay or double delivery | One atomic conditional update spends an authorization; idempotency keys | `src/server/authz.test.ts:188`, `src/server/enforcement-verify.test.ts:98` (EV-7), `src/server/gateway.test.ts:102`, `src/server/postgres.test.ts:131` and `:229` (PostgreSQL CI), `npm run e2e:enforcement` | All modes. At most once, not exactly once (`docs/security-limitations.md`) |
| T4 | Another agent's approval or key used | Authorizations scoped per agent; keys per agent, revocable | `src/server/agent-keys.test.ts`, `src/server/tenancy.test.ts` | All |
| T5 | TEND unreachable or erroring | Fail closed: no authorization, no run | `src/server/failure-modes.test.ts`, `npm run e2e:enforcement`, `redteam/live/hook-failclosed.mjs` | Gateway, hooks (`onFailure: block`, Claude Code 2.1.295 or later), SDK adapters if they treat an error as a no. A custom client that ignores errors is not covered |
| T6 | Rule bypass by rewording a shell command | Balanced v2 asks before every shell command except a few read-only ones; Strict asks always | `src/lib/agent-presets.test.ts` | Hooks. Text matching is a safety net, not a sandbox (`docs/assistant-integrations.md`) |
| T7 | Argument tricks (missing, mistyped, padded) | Unknown values never satisfy an allow rule | `src/server/conditions.test.ts`, `redteam/live/fuzz-policy.mjs` | All |
| T8 (hardened build) | Cross-tenant read or write | Workspace check on every id in the application, plus row-level security in the database | `src/server/routes.test.ts`, `src/server/tenancy.test.ts`, `src/server/postgres-tenancy.test.ts`, `redteam/live/tenant-matrix.mjs`; CI step "Defence in depth - with a route's workspace check removed, row-level security must still hold the tenant matrix" | All; needs the hardened database setup (see guarantees) |
| T9 | Cross-site request or clickjacking | `__Host-` cookie, SameSite, Origin and Sec-Fetch-Site checks, CSP with nonce and `frame-ancestors 'none'` | `src/lib/csp.test.ts`, `redteam/live/csp-browser.mjs`, `scripts/hosted-check.mjs` | Operator UI and API |
| T10 (hardened build) | Weak roles or two-step bypass | Role ranks per route; per-user TOTP | `src/server/rbac.test.ts`, `src/server/mfa.test.ts`, `redteam/live/rbac-matrix.mjs`; CI "Negative controls for roles and two-step sign-in" | Operators. A workspace cannot require two-step yet |
| T11 | Agent forges "a human approved" in the log | Agents may post a fixed set of event types, actor forced to `agent` | `src/server/audit.test.ts` | All |
| T12 | Silent edit of history | Hash chain with sequence numbers; kept checkpoint | `src/server/audit-chain.test.ts`, backup drill in the PostgreSQL CI job | Detects only. Someone with database write access can recompute the chain; the checkpoint is not anchored outside TEND automatically (`docs/audit.md`, "Not implemented") |
| T13 | Gateway credential leaks to the agent or log | Read at execution time, output allowlisted | `src/server/gateway.test.ts` | Gateway tools only |
| T14 | Hooks switched off by a repository you open | Managed install (`--managed`) | `npm run e2e:claude-coverage`, `npm run e2e:claude-managed` | Claude Code hooks. Tests are manual, not in CI (last run 2026-10-31). Not covered: `--bare` mode, administrators, other hosts |
| T15 | Compromised dependency | Lockfile, dependency gate with expiring allow-list, CodeQL, secret scan | CI jobs `static` and CodeQL in `.github/workflows/` | Build-time only; no runtime protection |
| T16 (hardened build) | Weak or missing production configuration | Start-up refuses weak admin token and unsafe database roles; deployment check before build | `src/server/deploy-check.test.ts`, `scripts/check-production-config.mjs`, `redteam/live/prod-config.mjs` | Production builds |

## Not defended

- An agent (or host) that does not call TEND, or that holds the real credentials: any cooperative integration.
- A fooled or tired approver; one shared approval right per role, no per-person approval identity beyond the account.
- Whoever controls the TEND server or database.
- Prompt injection, content scanning, rules over sequences of calls, malicious MCP tool descriptions.
- Processes on the same machine as the agent.
- Availability: a single deployment, no failover guarantee (see `docs/guarantees-and-limitations.md`).
