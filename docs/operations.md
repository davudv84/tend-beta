# Operating TEND securely

Procedures for whoever runs a TEND deployment. Each one says what was tested and where; anything marked **not tested** is a plan, not evidence.

## Responsibilities

| Area | Owner (fill in before production) | What it means |
| --- | --- | --- |
| Security contact and triage | _name_ | Receives reports (SECURITY.md), assigns severity, runs `docs/incident-response.md`. |
| Secrets | _name_ | Holds and rotates the secrets below; nobody else has them. |
| Database | _name_ | Backups, restores, the owner and runtime roles, grants after releases. |
| Releases | _name_ | Reviews changes to `src/server/db.ts`, `policy.ts`, `authz.ts`, `http.ts`, `session.ts` with a second person; CI must be green. |
| Audit checkpoints | _name_ | Takes and keeps audit-chain checkpoints outside TEND (below). |

One person may hold several roles, but the release reviewer should not be the only author of a security-relevant change.

## Secrets and how to rotate them

Keep secrets in the hosting provider's secret store (e.g. Vercel environment variables marked sensitive), never in the repository. `.env*` files
are git-ignored and CI runs secretlint.

| Secret | Used for | Rotation | Effect |
| --- | --- | --- | --- |
| `TEND_ADMIN_TOKEN` | platform admin sign-in | Set a new value (32+ random characters), redeploy. | Every admin-token session ends (sessions are bound to a key derived from the token, `src/server/session.ts`). Account sessions are unaffected. |
| `TEND_ADMIN_TOTP_SECRET` (optional) | second factor for the platform admin token | A new base32 secret (`openssl rand 20 \| base32`), redeploy, add it to the admin's authenticator app. | Turning it on, changing it or removing it ends every admin-token session (`src/server/session.ts` epoch; `admin-mfa.test.ts`). An unusable value disables admin sign-in instead of skipping the factor. |
| `TEND_CONTEXT_KEY` | signs the tenant context the database policies verify | See below. | Wrong or missing key: the server refuses to start, or (key removed while running) sees no tenant rows. |
| Agent API keys | each agent's identity | Dashboard or `POST /api/v1/agents/<id>/keys` (rotate), `DELETE` (revoke). Optional expiry: `keyExpiresInDays`, `TEND_KEY_MAX_AGE_DAYS`. | Old key refused at once; recorded as `key.rotated` / `key.revoked`. |
| Account sessions | operators' browsers | `DELETE /api/operator/sessions` (sign out everywhere); a password reset also ends all of that account's sessions. | Agent keys keep working: revoke them separately after a suspected compromise. |
| `DATABASE_URL`, `DATABASE_MIGRATE_URL` passwords | database logins | Change the password in the database provider, update the variable, redeploy. | **Not tested here** (provider-specific). |
| `TEND_VAPID_PRIVATE_KEY` | browser push | Generate a new pair, set both keys, redeploy. | Existing browser subscriptions stop receiving pushes until the browser subscribes again. **Not tested here.** |
| Mail provider key | sign-up and reset mail | Rotate in the provider, update the variable. | **Not tested here.** |

### Rotating `TEND_CONTEXT_KEY`

Keys live in the owner-only table `tend_context_keys`; several can be valid at once, so rotation needs no downtime:

1. Generate a key: `openssl rand -base64 48`.
2. Deploy with the new value. On start-up the server installs it next to the old one (with `DATABASE_MIGRATE_URL`, through the owner connection).
   Instances still running with the old key keep working.
3. When no instance uses the old key any more, remove it as the schema owner. The key id is the first 16 hex characters of
   `sha256(old key)`:
   ```sql
   SELECT kid, created_at FROM tend_context_keys ORDER BY created_at;
   DELETE FROM tend_context_keys WHERE kid = '<old kid>';
   ```
   A server that still holds the removed key now sees no tenant rows (fails closed) and a restart with it is refused.

Tested on PostgreSQL 16: `scripts/ops/context-key-rotation-drill.mjs` (both keys valid during rollout; old key fails closed after removal; a key
never installed sees nothing). In single-URL mode (the application logs in as the owner) a server restarted with an old key re-installs it; the
key only protects anything with a restricted login (`docs/database-roles.md`).

## Backups and recovery

The database holds everything: accounts, agents, rules, the audit log, and the context keys. Back it up with the provider's point-in-time
recovery (Neon, RDS, …) **and** periodic logical dumps kept elsewhere:

```bash
pg_dump --format=custom --no-owner --file tend-$(date +%F).dump "$DATABASE_MIGRATE_URL"
```

Use `pg_dump`/`pg_restore` of the **same major version as the server**: a newer `pg_restore` (18) writes settings an older server (16) rejects,
which the drill on GitHub Actions caught. Restore into a new database, never over the live one:

```bash
createdb tend_restore
pg_restore --no-owner --dbname "postgres://…/tend_restore" tend-2026-01-01.dump
```

After a restore, before pointing the application at it:

1. Start TEND against it with the same `TEND_CONTEXT_KEY` (the key table is in the dump; a different key is refused at start-up).
2. `npm run tend -- audit-verify --checkpoint "<last checkpoint you kept>"`. A dump taken after a tampering is caught here, not by a bare walk.
3. Re-run `node scripts/db-grants.mjs <runtime role>` if the runtime role is separate (`--no-owner` restores grant nothing).

Tested on PostgreSQL 16 (`scripts/ops/backup-restore-drill.mjs`, local cluster, synthetic tenants): dump 72 KB in 56 ms, restore in 124 ms; the
restored log verified against the checkpoint taken before the dump; tenant isolation started with the same key; agents' keys and the approval
flow worked on the copy; deleting the oldest events on the copy was missed by a bare walk and caught by the kept checkpoint. **Not tested:**
provider point-in-time recovery, restore time at production size, a restore drill on the hosted database.

Recommended targets (to be confirmed by the operator): recovery point 24 hours or better (point-in-time recovery: minutes), recovery time
4 hours. Run the drill at least quarterly and record the times.

## A stuck event lock

Every write that records an event takes one database lock shared by all workspaces. A request transaction waits for any lock at most 3 seconds
(`LOCK_TIMEOUT_MS` in `src/server/db.ts`, and never more than half the statement limit). If a stuck holder keeps it longer, the waiting request is
refused with HTTP 503 `database_busy` ("Nothing was done; do not act"), nothing is written, and on authorization, gateway and agent routes an
`enforcement.error` event with reason `lock_timeout` is logged, so repeated refusals page. The 3 seconds are one budget per request: what an earlier transaction of the same request already waited for the lock is deducted, so chained transactions (an expiry sweep, then the write; the gateway's event-record retries) cannot add up. There is no retry of the refused request inside the server. Work that follows the gated step starts with a budget of its own: the gateway's outcome record after a tool ran, and after-response tasks. Not deducted: row-lock waits (each transaction can still wait up to its remaining budget per row lock, up to the statement limit) and event-lock waits inside `asSystem` (a copy of the context). The cost is more
"do not act" answers while a holder is slow or stuck, and under bursts that queue longer than 3 seconds: an availability cost, not a safety one.
Migrations keep their own 10 second lock wait.

## Audit checkpoints

`npm run tend -- audit-verify` prints a checkpoint (`firstSeq:firstHash:headSeq:head`). Store it outside TEND (a ticket, a signed message, a
second system) daily and after every incident. Later runs with `--checkpoint …` detect a rewrite, a deleted prefix or an altered oldest entry up
to that point. Without a kept checkpoint a database owner can rewrite and re-chain history undetectably.

The server also logs an `audit.checkpoint` line itself (at most hourly per instance, only after new events): take its four values from the log
platform and pass them as `--checkpoint "firstSeq:firstHash:headSeq:head"`. Keep these lines under a retention and an access rule the database
owner does not control, or they prove nothing against that owner. They say nothing about events after the line or about `auth_events`, and they
are neither signed nor on write-once storage (not provided). Duplicate lines from several instances are normal. Verify against
every kept line, oldest first; only lines logged before a rewrite prove anything (a line after it certifies the forged chain), and lines that
disagree are evidence. With an owner login, demo pruning moves `firstSeq` and older lines fail falsely (the production role cannot prune). `headSeq`
shows the platform-wide event count, hour by hour (N instances log N samples an hour), to anyone who reads the logs.

## Monitoring

TEND emits redacted security events and raises alerts to `TEND_ALERT_WEBHOOK_URL` (`docs/monitoring.md`). Also forward logs to the provider's log drain and alert on these:

| Signal | Where | Meaning |
| --- | --- | --- |
| `[tend] unhandled error` | server log | A route failed; the response was 500. |
| `[tend] WARNING: TEND_DB_ISOLATION=off` / `… not a role split` / `… embedded single-process database` | start-up log | Production is running without a protection it should have. |
| start-up refused (`tenant isolation cannot be guaranteed`, `database schema is out of date`) | start-up log | Deployment misconfigured; nothing is served. |
| `[tend] could not write to the authentication log` | server log | Sign-in auditing is failing. |
| `signin.failed`, `signin.blocked`, `agentkey.rejected`, `log.suppressed` rising | `auth_events` (`/api/admin/audit`) | Guessing or a flood of bad keys. `log.suppressed` means records were dropped. |
| `key.revoked`, `policy.updated`, `policy.central_updated`, `account.disabled` | `events` / `auth_events` | Security-relevant changes; review that each was expected. |
| `audit-verify` not ok | scheduled job | The log was changed. Treat as an incident. |
| `GET /api/health` not `ok`, or `schema` lower than expected | uptime check | Down, or an old schema. |

**Not implemented:** metrics, persistent alerts, anomaly detection, a SIEM integration. Alert counters are shared across instances on PostgreSQL (see `docs/monitoring.md`); on the embedded database they are per process.

## Vulnerability management

- CI on GitHub Actions, on every pull request and on pushes to `main` and `security/**` (`docs/ci.md`): `security.yml` (types, lint,
  eslint-plugin-security, Semgrep, `npm audit` (production dependencies at any severity, all at critical), secretlint, the security suites on
  embedded and real PostgreSQL, mutation controls, drills), `codeql.yml` (security-extended queries), `secret-history.yml` (gitleaks over the
  whole history) and `zap.yml` (OWASP ZAP baseline against a local production build; security branches only until it is on `main`).
- CodeQL alerts are triaged in the repository's Security tab. An alert is dismissed only with a written reason that is also recorded in
  `SECURITY-VERIFICATION.md`; ZAP rule overrides live in `.zap/rules.tsv`, each with its reason.
- Dependencies: review `npm audit` weekly; patch critical/high within the SLA in SECURITY.md.
- Every fixed vulnerability gets a regression test named after it (see `SECURITY-VERIFICATION.md` for the pattern).
