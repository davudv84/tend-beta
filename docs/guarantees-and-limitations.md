# Guarantees and limitations

One page for customers. It sits above `docs/security-limitations.md` (the long list), `docs/threat-model.md` and `docs/security-claims.md`
(claim to evidence). Every guarantee names the test that shows it. If a test is not named, treat the statement as **UNVERIFIED**.

## 1. Guaranteed

> **Sections below describe the hardened build (PR #3, not merged).** Production (main @ e8678bb) does not have: roles per route, two-step sign-in, the experimental-page gate, row-level security, the start-up isolation self-test, the deployment check, or security alerts. Rows marked (hardened build) are not true in production until #3 is merged and deployed.

"Guaranteed" means: a named automated test fails if it stops being true. These are decisions and records made by the TEND server, and they
do not depend on the integration. Whether your agent obeys a decision does, and is in part 2.

| Guarantee | Test that shows it |
|---|---|
| An authorization is bound to the exact agent, tool, action, resource and detail; a changed request is refused | `src/server/authz.test.ts`, `src/server/gateway.test.ts`, `npm run e2e:authz` |
| An approval is spent at most once, also under concurrent attempts and a retry after a lost answer (at most once, not exactly once) | `src/server/authz.test.ts:188`, `src/server/enforcement-verify.test.ts:98` (EV-7), `src/server/gateway.test.ts:102`, `src/server/postgres.test.ts:131` and `:229` (PostgreSQL CI), `npm run e2e:enforcement` (`scripts/enforcement-demo.mjs` 157-167, 199-217) |
| Unlisted tools and unreadable rule sets are refused; a missing or malformed argument never satisfies an allow rule | `src/server/policy.test.ts`, `src/server/conditions.test.ts` |
| An agent's own rules can make a centrally governed action stricter, never looser | `src/server/central-policy.test.ts` |
| An agent key can be revoked on its own; another agent's approvals are invisible to it | `src/server/agent-keys.test.ts`, `src/server/tenancy.test.ts` |
| TEND's built-in `pay_invoice` can never be set to Allow | `src/server/permissions.test.ts` (`NEVER_AUTOMATIC`, `src/server/policy.ts:39`) |
| Requests, decisions and policy changes are written to a hash-chained log in the same transaction; an edited, removed or inserted entry breaks the chain when checked. The chain covers the `events` table only (`verifyAudit` in `src/server/audit-chain.ts` reads only `events`); `auth_events` is append-only but not chained, and a gateway outcome is written after the run (`docs/audit.md:8-10`) | `src/server/audit-chain.test.ts`, `src/server/audit.test.ts` |
| Gateway tools (the 8 built-in ones) run only after a spent authorization, with the credential kept out of the agent, the log and the response | `src/server/gateway.test.ts`, `npm run e2e:gateway` |
| When TEND is down or errors, the gateway runs nothing | `src/server/failure-modes.test.ts`, `src/server/gateway.test.ts` |
| (hardened build) Roles gate each route; per-user two-step sign-in works when turned on | `src/server/rbac.test.ts`, `src/server/mfa.test.ts`, `redteam/live/rbac-matrix.mjs` |
| (hardened build) The experimental demo pages answer 404 unless `TEND_EXPERIMENTAL=1` (checked statically: each layout calls `notFound()`; runtime 404 checked by QA on a built server) | `src/lib/experimental.test.ts` |

## 2. Conditional

True only if the condition holds. Where TEND cannot check the condition, it says so.

| Statement | Condition |
|---|---|
| Another tenant cannot read your data | Production runs the hardened build and database setup: a restricted runtime login (not the owner), row-level security on, `TEND_DB_ISOLATION` not turned off. Start-up refuses otherwise unless `TEND_DB_ALLOW_OWNER_LOGIN=1` is set (then RLS does not stop SQL injection). See `docs/database-roles.md`. Tests: `src/server/postgres-tenancy.test.ts`, `redteam/live/tenant-matrix.mjs`. Production also needs `TEND_CONTEXT_KEY` (32 or more characters) and `TEND_MFA_KEY` set. **(hardened build)**: production (main @ e8678bb) does not include this yet (`docs/security-changelog.md`). |
| A tool call is stopped when TEND says no | The tool is one of the gateway's 8 built-in tools, **or** the integration honours the answer. SDK, hooks, MCP proxy and Python gate are cooperative: an agent or host that skips the call, removes the hook, or holds the real credentials acts without TEND, and TEND does not see it. See `docs/integrations.md`. |
| Hooks block when TEND is down or errors | Hooks installed with `onFailure: "block"`, and Claude Code 2.1.295 or later (`examples/hooks/tend-hooks.mjs:475`). Tests: `redteam/live/hook-failclosed.mjs`, `npm run e2e:claude-hooks` (manual, last run 2026-10-31). |
| Claude Code hooks are not switched off by a repository | The managed install is used (`--managed`, administrator rights). Not covered: `--bare` mode, anyone with administrator rights, other hosts. `docs/assistant-integrations.md`. |
| The audit log shows tampering | The checkpoint printed by `audit-verify` is kept outside TEND and passed back with `--checkpoint`. Without it, someone who can write to the database can recompute the chain. |
| Gateway credentials are isolated | They are gone from everywhere the agent can reach, and the target accepts them only from TEND (`docs/gateway.md`). |
| Retries cannot run an action twice at the target | The upstream tool honours the idempotency key TEND passes. |
| Approvals mean something | The approver reads the request. TEND shows every argument but cannot judge what a request means. Anyone with the operator role or higher can approve; there is no two-person rule. |
| Alerts reach you | `TEND_ALERT_WEBHOOK_URL` is set and watched. On PostgreSQL alert counters are shared across server instances; on the embedded database, and while the counter store is failing, each process counts alone. Counting uses a fixed window, so a burst across a window edge can go unalerted (`docs/monitoring.md`, Limits). |
| Availability | One deployment in one region on the provider you choose. No failover, no uptime commitment. A TEND outage stops protected actions (fail closed) rather than letting them through. |
| Two-step sign-in protects an account | The person turned it on. A workspace cannot require it yet. |

## 3. Not provided

- No SOC 2 report, ISO 27001 certification or any other attestation.
- No independent penetration test or security review. Reviews so far are internal and AI-assisted (`SECURITY-VERIFICATION.md`, `docs/security-review-2026-11.md`).
- No compliance guarantee (GDPR, HIPAA, PCI or other). The legal pages are incomplete: see `TODO(founder)` in `docs/incident-response.md` and the imprint, privacy and terms pages.
- The audit chain is not anchored outside TEND automatically (`docs/audit.md`, "Not implemented").
- The MCP proxy gates `tools/call` only; `resources/read` and other non-tool methods pass through unchecked (after the SF-02 fix is integrated: a known design limit, `docs/integrations.md`).
- No universal enforcement: TEND cannot stop an integration or agent that does not ask it.
- No single sign-on; roles are managed through the API (a screen is coming).
- No detection of prompt injection, poisoned tool descriptions or leaked data; no rules over sequences of calls.
- No service-level agreement, on-call rotation or 24/7 monitoring.
- No bug bounty. Reports go through GitHub private vulnerability reporting (`SECURITY.md`).
- Only demonstration gateway tools exist (the payments API is fake).
