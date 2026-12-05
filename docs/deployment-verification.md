# Verifying that a deployment runs the hardened build

For a customer or the owner. Only checks that exist in the code are listed. Names only, never values: none of these commands prints a secret,
and you should not paste one into a ticket.

Production is `main` at `e8678bb` and **does not include the hardening on `security/ci-green`** (`docs/security-changelog.md`). Until pull
request #3 is merged and deployed, a production deployment is expected to fail the checks that depend on the later work; say so in your report
rather than treating a pass on a preview as a pass for production. Two checks tell the builds apart: `GET /sanctuary` answers 404 on
the hardened build, and the build log shows "Deployment check passed" only on a build that has the deployment check.

## 1. Which commit is running

`GET /api/health` has a `commit` field (`buildCommit` in `src/server/build-info.ts`): the git sha the build was made from, taken from
the `VERCEL_GIT_COMMIT_SHA` build variable when it is 7 to 64 hex characters (lower-cased), and `null` when that is unset or not a hex sha (for
example a local or non-Vercel build). Compare it with the sha you expect (`git log`, or the merged pull request). A `null` or a different sha
means: do not trust the deployment, and fall back to the provider's page below. The field exists only in builds that contain it; production
e8678bb does not, so there `/api/health` has no commit field and you must use the provider:

- Vercel: the deployment's page shows the Git commit it was built from, and the build log starts with the deployment check
  (`TEND deployment check (VERCEL_ENV=..., branch ...)`, `scripts/deploy-check.mjs`). That is the source of truth. On a build without the `commit` field, **UNVERIFIED**
  from the outside by any TEND endpoint.
- Compare that commit with the one you expect (`git log`, or the merged pull request).

## 2. `/api/health`

`GET /api/health` (`src/app/api/health/route.ts`, no secret needed) returns exactly:

| Field | Meaning |
|---|---|
| `ok` | `true` when the server answered and read its database |
| `schema` | highest applied migration number (`schema_migrations`) |
| `storage` | `postgres` or `embedded`. A production deployment should say `postgres`; `embedded` is the single-process local database |
| `tls` | only with PostgreSQL: how the database certificate is checked (`tlsMode`, `src/server/db.ts`) |
| `commit` | the deployed git sha (hex, from `VERCEL_GIT_COMMIT_SHA`), or `null` when unset or not a hex sha; absent on builds before it was added (e8678bb) |

It does not report the isolation state or the role split. Those come from the start-up self-test (section 4), which refuses
to start rather than reporting.

## 3. Security headers and CSP

From outside, no secret:

```
node scripts/hosted-check.mjs https://your-tend-host
```

It checks, among others: health reports PostgreSQL and a schema of at least 11, the instance is private with no demo agents, HSTS,
`Content-Security-Policy`, no sniffing or framing, no `X-Powered-By`, signed-out API routes refused, agent endpoints return 401 without a key,
a cross-site sign-in is refused, `/.env`, `/.git/config` and `/package.json` are not served, and the SDK files hold no key. The headers
themselves are set in `next.config.ts` (static ones) and `src/proxy.ts` (CSP with a per-request nonce, `src/lib/csp.ts`).

For the CSP in a real browser, run from a checkout: `node --no-warnings redteam/live/csp-browser.mjs` (also a CI step, `.github/workflows/security.yml`).
`TEND_EXPERIMENTAL` must not be set: `/sanctuary`, `/labs`, `/reflections`, `/research`, `/check-ins` and `/prototype` should answer 404
(`src/lib/experimental.test.ts`).

## 4. Row-level security and database roles

- **At every start** (builds that contain the self-test only; on e8678bb a missing warning proves nothing) the server checks by actual privileges that the runtime login is restricted (not the owner, no BYPASSRLS, no
  CREATEROLE, cannot change the audit log tables) and refuses to start in production otherwise (`enableIsolation` in `src/server/db.ts`;
  `docs/database-roles.md`). A deployment that serves requests passed this. The exception is `TEND_DB_ISOLATION=off` or
  `TEND_DB_ALLOW_OWNER_LOGIN=1`, which log a warning at every start; look for `[tend] WARNING: TEND_DB_ISOLATION=off` and `[tend] WARNING: TEND_DB_ALLOW_OWNER_LOGIN=1` (`src/server/db.ts:650`) in the start-up log.
- **At deploy time** the deployment check reads the migrated database without writing: ownership, row-level security enabled and a policy
  on each tenant table, runtime rights, tenant isolation (`src/server/deploy-check.mjs`, `RLS_TABLES`; test `src/server/deploy-check.test.ts`).
  It runs inside the Vercel build (`npm run build` calls `scripts/deploy-check.mjs`). Read its output in the build log.
- **Locally, against a database you operate:** `npm run db:check` (connects, **applies migrations**, then proves it can write in a rolled-back transaction; never against production without owner approval),
  `node scripts/check-production-config.mjs <file>` (non-secret rules on a configuration file you build from your own values),
  `redteam/live/prod-config.mjs`, and `redteam/live/tenant-matrix.mjs` with row-level security on (a CI step on PostgreSQL).
- **Beta instances:** `npm run beta:check` (configuration rules, including `TEND_DEMO=0`) and `npm run beta:live -- name=https://host` (proves
  one instance refuses another's keys and sessions; owner-only: it needs each instance's admin token).

## 5. Checklist

| Check | How | Expected |
|---|---|---|
| Commit is the one you intended | `GET /api/health` `commit`; if it is `null` or absent, the provider's deployment page | matches the expected sha |
| Health | `GET /api/health` | `ok: true`, `storage: "postgres"`, `schema` equal to the migrations in the build |
| Outside check | `node scripts/hosted-check.mjs <url>` | `0 failed` |
| Experimental pages hidden | `GET /sanctuary` | 404 |
| Start-up log has no isolation warning (builds with the self-test only) | provider's log | neither `[tend] WARNING: TEND_DB_ISOLATION=off` nor `[tend] WARNING: TEND_DB_ALLOW_OWNER_LOGIN=1` |
| Deployment check passed | build log | no `BLOCKING` lines; it ends with "Deployment check passed" |
| Audit chain verifies | `npm run tend -- audit-verify --checkpoint <the one you kept>` | verifies (needs the checkpoint to cover deleted prefixes) |
