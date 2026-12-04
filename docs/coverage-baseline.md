# Coverage baseline (T-11)

Measured at 9583f45 with Node's built-in coverage, no new dependency:

    node --no-warnings --experimental-test-coverage --test-coverage-include='src/server/**' \
      --test-coverage-include='examples/mcp-proxy/**' --test-coverage-include='examples/hooks/**' \
      --test-coverage-include='public/sdk/tend.mjs' --test-coverage-exclude='**/*.test.*' --test <the npm test file list>

Result: 787 tests, 730 pass, 0 fail, 57 skipped, 6m58s wall time (no PostgreSQL locally).
**These numbers exclude every PostgreSQL-only test** (`postgres*.test.ts`, `rls.test.ts`, parts of `deploy-check.test.ts`, `scripts/ci/*`). The CI `postgres` job covers more than shown here.
The report gives line, branch and function %, but uncovered *lines* only (not branches), so branch gaps below are read from source.

## Numbers

`src/server` as a whole (all files): line 91.24, branch 87.11, funcs 89.46.

| File | line % | branch % | funcs % | uncovered lines |
|---|---|---|---|---|
| authz.ts | 100.00 | 96.49 | 100.00 | |
| policy.ts | 100.00 | 97.35 | 95.77 | |
| permissions.ts | 100.00 | 90.91 | 100.00 | |
| gateway.ts | 97.37 | 80.43 | 100.00 | 172 199 225 302 314 339 393 (sandbox tool `catch` -> not_found, list/read/delete_failed, sandbox_unavailable) |
| agent-auth.ts | 100.00 | 95.00 | 80.00 | |
| auth.ts | 100.00 | 100.00 | 100.00 | |
| http.ts | 93.91 | 92.86 | 90.00 | 43-50 (afterResponse fallback), 193-196 (requireAdmin after the 404 check) |
| session.ts | 99.10 | 98.82 | 100.00 | 45-46 (invalid URL in loopback check) |
| accounts.ts | 99.18 | 88.30 | 97.37 | 155-157 (duplicate-email race) |
| mfa.ts | 98.15 | 80.95 | 100.00 | 27-28 (the development fallback that stores a `plain.` secret; the production 503 is covered by MFA-5) |
| rbac.ts | 100.00 | 100.00 | 100.00 | |
| members.ts | 100.00 | 75.00 | 100.00 | |
| repo.ts | 100.00 | 93.97 | 100.00 | |
| audit-chain.ts | 95.18 | 86.84 | 100.00 | 78-81 (checkpoint head gone / head hash differs) |
| db.ts | 82.62 | 78.99 | 56.06 | 539-667 (runtime grants, context key, enableIsolation, loginCanEscalate), 790-954 (postgres() pool) |
| db-context.ts | 88.52 | 75.00 | 75.00 | 42-44 (bindSystem), 58-61 (contextSettings validation) |
| security-events.ts | 100.00 | 92.06 | 90.48 | |

Integration code (the wrappers' own tests run subprocesses and the gate through other copies, see note):

| File | line % | branch % | funcs % | uncovered lines |
|---|---|---|---|---|
| examples/mcp-proxy/tend-mcp-proxy.mjs | 83.81 | 73.21 | 89.47 | 89-105 |
| examples/hooks/tend-hooks.mjs | 86.11 | 65.65 | 82.46 | install-managed 399-431, uninstall/status 456-470, others |
| public/sdk/tend.mjs | 32.13 | 40.00 | 3.57 | most of the file |

Note on `public/sdk/tend.mjs`: the low number is not an untested gate. `examples/adapters/sdk.test.mjs` proves the file is byte-identical to what `scripts/build-sdk.mjs` builds from `examples/*`, and the gate logic is exercised through `examples/claude-agent/gate.mjs` (`gate.test.mjs`). The shipped file itself is never imported by a behavioural test, so the drift test is the only protection.

## Where the uncovered lines sit, by risk

1. `audit-chain.ts` 78-81: a checkpoint whose head row is gone or has a different hash (tail truncation / rewrite of history up to the checkpoint) returns ok:false. Deny path of the verifiable-audit pillar, no test reaches it. The existing checkpoint tests cover oldest-event, deleted prefix and interior rewrite only. Not in the PG tests either (`grep headSeq` finds only `audit-chain.test.ts`).
2. `http.ts` 193-196: `requireAdmin` past the disabled check. No test names `admin_required`: nothing asserts that a normal operator gets 403, nor that the admin scope is bound. Authorization deny path.
3. `db-context.ts` 58-61 and 42-44: `contextSettings` rejects a workspace id not matching the pattern (the value is written into SQL as a literal); `bindSystem` outside a request. The injection guard has no direct test. RLS tests (PG) exercise the happy context only.
4. `mfa.ts` 27-28: the uncovered lines are the development path without a key (`plain.` secret); the production 503 is asserted in MFA-5 (corrected: the first version of this note had it backwards).
5. `gateway.ts` sandbox `catch` branches (7 of them): all fail closed (`not_found`, `read_failed`, `delete_failed`, `sandbox_unavailable`). `postgres.test.ts` runs the sandbox tools only on success, so PG does not cover them. Lower risk because every branch throws.
6. `db.ts` 539-667, 790-954: isolation set-up and pool open. Covered in CI by `rls.test.ts` (RLS-1, -5, -8, -9, -12, -13, -15) and `postgres.test.ts`; this is a measurement gap here, not a test gap.
7. `accounts.ts` 155-157: two sign-ups racing on one address answered like an existing address (no enumeration). Needs a real unique violation; `hardening.test.ts:72` only checks the error text is redacted. PostgreSQL race test would cover it; none exists.
8. `session.ts` 45-46: malformed URL in the loopback-cookie check returns false (secure by default). Trivial.
9. `http.ts` 43-50: `afterResponse` fallback. Reliability, not security.
10. Hooks `install-managed`/`uninstall`/`status --managed` (tend-hooks.mjs 399-470): the managed (root-owned, `allowManagedHooksOnly`) install path that protects against an agent disabling its hooks has no test; it needs root, so only a refactor to injectable paths makes it testable.

## Ten most valuable missing tests (checked against existing tests)

1. Auditability: `verifyAudit` with a checkpoint whose head event was deleted (tail truncation) fails with "your checkpoint head ... is gone"; and with the head row rewritten fails with "head hash differs". Absent (see 1).
2. Auditability: events appended by one tenant with the checkpoint of another do not verify (checkpoint binds the chain, not just the workspace). Not found in `rls.test.ts`/`postgres*.test.ts` (RLS-7 covers one global chain only); verify before writing.
3. Runtime authorization: a non-admin operator calling every `requireAdmin` route gets 403 `admin_required`, and a viewer cannot reach it either. Absent (`admin_required` is in no test).
4. Runtime authorization: `contextSettings` with a hostile workspace id (quote, semicolon, over-long, uppercase) yields the empty workspace, and the transaction sees no tenant rows (fail closed). Absent.
5. Agent identity: a key revoked in transaction A is refused by an already-open request in transaction B on PostgreSQL after commit, for the gateway consume path (the existing `revoking a key while the agent is executing` covers execution, not a second consume with a still-valid token). Check before writing: partly covered by postgres.test.ts:295.
6. Policy enforcement: each gateway sandbox failure (missing file, unreadable file, symlink escape, sandbox dir missing) returns a deny/failed result and writes an audit event without the path content. Not found: only success paths are covered.
7. Human approval: an approver cannot decide their own agent's request when `selfApproval` is off, and the second of two concurrent decisions records nothing. Partly present (`two people deciding at once`); the self-approval variant is absent. Verify before writing.
8. Agent permissions: a role downgrade applies to an agent key's *operator-issued scopes* on its next call. Operators are covered by RBAC-4; the agent-key side is not found in `rbac.test.ts` or `agent-keys.test.ts`. Verify before writing.
9. Identity/MFA: in production without `TEND_MFA_KEY` enrolment returns 503 and never stores a `plain.` secret. Absent.
10. Account enumeration: two sign-ups racing on one address on PostgreSQL both get the same response and only one row exists (`users_email_key` branch). Absent.

## CI recommendation

Measuring is cheap: no dependency; the instrumented run took 6m58s locally (I did not time a plain `npm test` for comparison). Add a non-blocking step to the `test` job in `.github/workflows/security.yml`: run the same command, upload the report as an artifact, and in the `postgres` job run it on the PostgreSQL-only files with `--test-coverage-include='src/server/db*.ts'`, so the isolation code counts. No threshold gate yet: gather three to five runs, then consider a floor per security module (authz, policy, gateway, audit-chain, rbac) that only goes up. Node's report prints lines only for uncovered code; use `--test-reporter=lcov` if branch-level gaps are needed.

## T-11b: what was written

New file `src/server/deny-paths.test.ts` (9 tests, run without PostgreSQL) and `src/server/postgres-signup.test.ts` (1 test, CI-verified only: needs `TEND_TEST_DATABASE_URL`). Each deny-path test was checked by neutralising the check it protects and restoring it afterwards.

| Gap | Test | Check neutralised: test fails |
|---|---|---|
| 1 head deleted / rewritten | `deny-paths` 1, 2 | `audit-chain.ts` head block: yes |
| 2 other history's checkpoint | `deny-paths` 3 | same block: yes (head-only check) |
| 3 admin routes | `deny-paths` 4 (routes found in source, 5 today) | `http.ts` `!s.admin` throw: yes |
| 4 hostile workspace id | `deny-paths` 5 | `db-context.ts` revalidation: yes |
| 9 MFA key | `deny-paths` 6 | `mfa.ts` production 503: yes |
| 6 tool failures | `deny-paths` 7, 8 | `gateway.ts` invoke failure branch: yes |
| 10 sign-up race | `deny-paths` 9 (simulated race) and `postgres-signup` (real pool) | `accounts.ts` `users_email_key` catch: yes (unit); PostgreSQL version not run locally |

Corrections to the list above: #5 already exists (`sandbox-tools.test.ts` "a revoked key stops new requests at once and cancels an approval it had not used yet"); #7 has no feature behind it (there is no self-approval setting in the code); #8 operators are covered by RBAC-4. Uppercase is a legal workspace id (`/^[A-Za-z0-9_.:-]{1,64}$/`); the test pins that instead of treating it as hostile. The caller of a failed tool only ever sees `tool_error` (by design, no oracle for which files exist), so the specific causes (`not_found`, `sandbox_unavailable`, `list_failed`) are not observable in a test; the test checks the fail-closed behaviour, not the code.
