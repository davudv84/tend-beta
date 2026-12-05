# Isolated preview deployment checklist (Vercel + Neon)

For a **preview** first, on a separate Neon branch with synthetic data, never the production database. Nothing here has been run against
Vercel or Neon from this repository's tests: every item below is a step for the operator, with how to check it.

> **Breaking change for the current deployment:** since this round a production server **refuses to start** with a single owner
> `DATABASE_URL` (Vercel's default Neon integration) unless the restricted login below is set up, or `TEND_DB_ALLOW_OWNER_LOGIN=1` is set
> explicitly (logged at every start; RLS then does not stop SQL injection). Do steps 1–3 before the next production deploy.

## 1. Database identities (Neon SQL editor, as `neondb_owner`, on the preview branch)

```sql
CREATE ROLE tend_app LOGIN PASSWORD '<generated, 32+ chars>' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT CONNECT ON DATABASE neondb TO tend_app;
```
Nothing else: TEND's start-up (as the owner) migrates, grants `tend_app` exactly its privileges and revokes `TEMPORARY` from `PUBLIC`.

## 2. Environment variables (Vercel → Project → Settings → Environment Variables, scope "Preview", all marked Sensitive)

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | the **pooled** endpoint's URL, user `tend_app` with its password, `?sslmode=require` |
| `DATABASE_MIGRATE_URL` | the **direct** (unpooled) endpoint's URL, user `neondb_owner`, `?sslmode=require` |
| `TEND_CONTEXT_KEY` | `openssl rand -base64 48` |
| `TEND_MFA_KEY` | `openssl rand -base64 48` (a different value) |
| `TEND_ADMIN_TOKEN` | `openssl rand -hex 32` (or `TEND_ADMIN=0`). At least 32 characters, at least 14 distinct, no repeated pattern: the preflight and the server use the same rule (`src/server/admin-token-rule.mjs`) |
| `TEND_APP_URL` | `https://<preview host>` |
| `TEND_ALERT_WEBHOOK_URL` | an HTTPS receiver you control (optional but recommended) |

Deployment targets (not secret, so **not** Sensitive; the deployment check compares the real URLs with them):

| Variable | Value |
| --- | --- |
| `TEND_EXPECT_DB` | the database name, e.g. `tend_preview_fresh` |
| `TEND_EXPECT_NEON_ENDPOINT` | the preview branch's endpoint id: Neon → Branches → the branch → Computes, `ep-…` |
| `TEND_EXPECT_RUNTIME_USER` | the restricted login in `DATABASE_URL`: the role created in step 1, e.g. `tend_app` (not `tend_runtime`, which is only the default name of the NOLOGIN role of owner-login mode) |
| `TEND_EXPECT_MIGRATE_USER` | the owner in `DATABASE_MIGRATE_URL`, e.g. `neondb_owner` |
| `TEND_PRODUCTION_NEON_ENDPOINT` | the **production** branch's endpoint id. A preview fails if any of its variables contains it |
| `TEND_ALLOW_MIGRATIONS` | leave unset. Set `1` only to approve the migrations the check reports as pending, then remove it |

For Production the same `TEND_EXPECT_*` variables are required, with the production values (`TEND_PRODUCTION_NEON_ENDPOINT` optional there,
equal to `TEND_EXPECT_NEON_ENDPOINT` if set).

Remove the integration's `POSTGRES_URL*` and `PG*` variables from the preview scope: the deployment check refuses any that points at the
production endpoint (TEND reads `POSTGRES_URL` only when `DATABASE_URL` is unset).

## 3. Deployment check (inside Vercel, values never printed)

`vercel env pull` writes a placeholder for every Sensitive variable, so a local check cannot validate the real connection strings. The check
therefore runs **inside the deployment**, where the real values are: `npm run build` starts with `node scripts/deploy-check.mjs`, and the server
repeats it at every start before its first write (`src/server/deploy-check.mjs`). On a Vercel preview or production it:

1. compares both URLs with the targets above (login, database, Neon endpoint, password present, `sslmode`), and for a preview scans every variable
   for the production endpoint. Nothing connects until this passes;
2. connects with each URL in a `READ ONLY` transaction (rolled back) and checks the runtime login (no superuser, BYPASSRLS, CREATEROLE, CREATEDB,
   no privileged or owner membership, cannot create in `public`, no access to `tend_context_keys`) and the owner (right login and database, owns
   TEND's tables, schema version);
3. refuses pending migrations unless `TEND_ALLOW_MIGRATIONS=1` is set for the deployment.

Any problem fails the build ("stopping before deployment. Nothing was written to any database.") and the build log lists each one by variable
name. The log shows logins, database names, versions and yes/no only.

The local preflight (`node scripts/check-production-config.mjs <file>`) still checks the non-secret rules on a file you build from your own copies
of the values (`umask 077`, delete it afterwards); it cannot replace the deployment check.

Also in the Preview scope: `TEND_DEMO=0`. The demo (on by default) seeds synthetic agents on every dashboard poll and its retention needs DELETE rights the
restricted login deliberately lacks.

`TEND_EXPERIMENTAL` (default off) shows the demo-only pages (Sanctuary, reflections, research, check-ins, Labs, prototype). Never set it in a customer
or beta deployment; unset, or anything but `1`, answers 404 for them. The preflight and the deployment check block a build that sets `TEND_EXPERIMENTAL=1` or `TEND_CSP=report|off`, and (production) one whose `TEND_DEMO` is not `0`.

## 4. Deploy the preview and check

| Check | How | Expect |
| --- | --- | --- |
| Starts with isolation | `curl https://<preview>/api/health` | `ok: true`, `storage: postgres`, `tls` an sslmode that verifies the certificate (not `none`); Vercel logs show no `WARNING` and no `tenant isolation cannot be guaranteed` |
| Runtime login is restricted | Neon SQL: `SELECT usename FROM pg_stat_activity WHERE datname='neondb'` during requests | `tend_app`, not `neondb_owner` (the owner appears only at cold starts) |
| Grants | Neon SQL: `SELECT has_table_privilege('tend_app','events','DELETE'), has_database_privilege('tend_app','neondb','TEMPORARY')` | `f, f` |
| Security headers | `curl -sI https://<preview>/` | HSTS, CSP, `X-Content-Type-Options`, `frame-ancestors 'none'`; session cookie `__Host-…; Secure; HttpOnly; SameSite` |
| Tenant matrix | run `redteam/live/tenant-matrix.mjs` against the preview (it needs its own adaptation to a remote URL: **not built**) | — |
| Alerts | 30 wrong sign-ins on a synthetic account | one `auth_failures` alert at the webhook |
| Backup | Neon: create a branch from a past point in time; start a second preview against it; `npm run tend -- audit-verify --checkpoint …` | verifies against a checkpoint taken before |
| Pooling | 50 concurrent requests from two synthetic tenants (e.g. the e2e suites against the preview URL) | no cross-tenant data, no `prepared statement` errors |

## 5. Rollback

**Rule: customer data is never served by e8678bb** (or any build without row-level security, two-step sign-in and key expiry). Rolling back to it is allowed only (1) before any pilot customer data, MFA enrolment, expiring key or invited member exists, or (2) with production **closed to all traffic** while it runs. After the first cut-over the rollback target is the previous hardened build with the same migrations, the same `tend_app`, `DATABASE_MIGRATE_URL` and `TEND_CONTEXT_KEY`, and no database change. At the first cut-over the previous deployment is e8678bb, which is not hardened. Redeploying it runs the OLD code:

- The schema stays at the new version (the previous code ignores the new tables and columns, and keeps writing; the audit chain keeps verifying).
- The old code cannot start on the restricted login (`tend_app`: `permission denied for schema public`) and has no `DATABASE_MIGRATE_URL`. It runs only with the **owner** login in `DATABASE_URL`, and the owner is not subject to row-level security: **no database tenant isolation**.
- **No two-step sign-in**: an account with MFA signs in with its password alone.
- **Expired agent keys are accepted again** (`key_expires_at` is ignored).
- No roles (owner/admin/operator/viewer): members and viewers invited under the new release act with full rights. No per-workspace limits, no security alerts, no audit checkpoint line, no `database_busy` fail-closed answer.

Every step here is an owner action (CLAUDE.md rule 3); switching `DATABASE_URL` to the owner login is a Vercel setting change that puts the schema owner's password into the runtime environment. Whether Vercel's rollback reuses the old deployment's own saved settings or the current ones is **not verified**: find out on a preview before relying on it.

**Closing production.** TEND has no shutdown switch: `TEND_ADMIN=0` and `TEND_ACCOUNTS=0` stop neither agent keys nor existing sessions. Close production with a Vercel Firewall rule that denies all requests to the production domains. Vercel Deployment Protection alone does **not** close it: agents set up with `TEND_PROTECTION_BYPASS` send the `x-vercel-protection-bypass` header (`src/lib/connect-snippet.ts`) and pass. Closing must also rotate or remove the bypass secret, or use a firewall rule that ignores the header. Confirm the closure from outside: `/` and `/api/v1/authorizations`, with and without the header, must all be refused.

**Before a migrating deploy** (the Neon restore point): close production; create a Neon branch from the production branch (current data) named `pre-<release>-<UTC time>` while it is closed; record the time and the audit `headSeq`; deploy with `TEND_ALLOW_MIGRATIONS=1`; run the checks below against the deployed URL; re-open; remove `TEND_ALLOW_MIGRATIONS`. "A Neon restore to the point taken before it" below means this branch. After a restore, serve from e8678bb only if the restored database passes rule (1) (owner-run counts); otherwise stay closed and fix forward.

**After rolling forward from e8678bb** (whenever e8678bb served any traffic), before re-opening:
- Rotate `TEND_ADMIN_TOKEN` (ends operator sessions).
- **Account sessions made on e8678bb with a password alone stay valid for up to 7 days** (`USER_SESSION_TTL`), and the application cannot end all account sessions (`revokeAll` is per user). The owner must expire them on the production database, which is a production database operation needing the owner's explicit approval: `UPDATE operator_sessions SET revoked_at = (extract(epoch FROM now()) * 1000)::bigint WHERE revoked_at IS NULL;` (table `operator_sessions`, `revoked_at` is BIGINT milliseconds, as `src/server/session.ts` writes it).
- Revoke every agent key issued or rotated in the rollback window (take its start and end from Vercel's deployment times) and re-issue keys that should have expired.
- Review `auth_events` and the audit log for the window (sign-ins, members, policies, keys); check that accounts with two-step sign-in still have it, and tell users who enrolled.
- **Rotate the owner password** (it served every request without row-level security). Order: rotate the password in Neon, **then** update `DATABASE_MIGRATE_URL` in Vercel, **then** redeploy, in the same closed window; otherwise the candidate cannot migrate or start. After the rotation an accidental instant rollback to e8678bb cannot connect: it fails closed. (Not verified: whether a Neon restore brings back the old password.)

**Re-open only when**, against the **deployed** build and not locally (`/api/health` shows the expected commit sha and `schema: 26`; the deploy-check log of that deployment passed): an account with two-step sign-in needs the code, an expired key is refused, workspace A cannot read B, and `verifyAudit` is ok (`npm run security:live`, `scripts/hosted-check.mjs`, pointed at the deployed URL). `redteam/attacks.ts` uses an in-memory database and proves nothing about the deployment.

Do not drop `tend_app` while any deployment uses it. The undo for a bad migration is a Neon restore to the point taken before it (it loses every write after that point), not a code rollback.

## Not covered

Rate limits are per serverless instance (and per database for the ones stored in `rate_limits`); put Vercel's firewall rate limiting in front
for volumetric abuse. Logs: TEND never logs secrets or request bodies (`docs/monitoring.md`); Vercel's own request logs contain URLs and IPs.
