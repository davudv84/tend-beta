# Security changelog

Dates are commit dates. Entries come from `git log`, pull request #3 ("Security hardening, CI repair and production safeguards", head
`security/ci-green`, base `main`, **open, not merged**) and `docs/security-claims.md`.

> **Production does not include any of this.** Production is `main` at `e8678bb` (2026-11-30). Everything below "Unreleased" is on
> `security/ci-green` and reaches production only when pull request #3 is merged and deployed. Verify what a deployment runs with
> `docs/deployment-verification.md`.

PR #3's description lists as remaining work: complete credential isolation, verify outstanding end-to-end tests, review remaining CodeQL
alerts, independently review the final timing-test change, verify production deployment configuration. Its validation figures (candidate
`0cf5e3d`: 9 required checks passed, 731 tests passed with 53 permitted skips, PostgreSQL 65/65, guard tests 88/88) are the author's
statement; this file does not re-run them. On release candidate `rc/pilot-1` at `8b60bf9`, the CI PostgreSQL job has 70 tests (70/70, run locally by QA); not deployed.

## Unreleased (release candidate `rc/pilot-1`: trust-claims, qa/coverage, backend/tenant-audit and backend/alert-counters; not merged to `main`)

- Unsupported claims corrected on the site and in the compare table: at most once (not exactly once), the payment lock only for the built-in
  `pay_invoice`, integrations labelled verified, tested or unverified, roles and two-step sign-in described consistently, cooperative paths
  not described as blocking (`docs/security-claims.md`).
- Experimental pages (Sanctuary, reflections, research, check-ins, Labs, prototype) return 404 unless `TEND_EXPERIMENTAL=1`; customer screens
  no longer link to them (`src/lib/experimental.test.ts`).
- Security reports go to GitHub private vulnerability reporting (`SECURITY.md`); unconfirmed response-time and legal promises removed.
- Trust documents: `docs/threat-model.md`, `docs/guarantees-and-limitations.md`, `docs/integrations.md`, `docs/deployment-verification.md`,
  this file, and a detection section in `docs/incident-response.md`.

- Coverage tests: minimum test count raised from 763 to 798 (`ci/test-policy.json`), including tests for the audit export under row-level
  security, the pre-v2 hash formula and the unsafe-number and `argsTruncated` paths.
- Operator mutations and exports are rate limited per user account, not per session (`dceb5c8`, SF-16, SF-17).
- `GET /api/v1/audit`: a workspace exports its own events with their hashes. It does not prove continuity; a rewrite that recomputes a row's
  hash passes (`docs/audit.md`, "Customer export").
- `GET /api/health` reports `commit`, the build's git sha or `null` (`src/server/build-info.ts`, T-20; `docs/deployment-verification.md`).
- Non-finite numbers and integers beyond 2^53-1 in authorization arguments are refused with 400 `unsafe_number` (SF-14).
- An approval text cut for the event is flagged `argsTruncated` (SF-15).
- `read_note` opens note files with `O_NOFOLLOW`, checks the opened handle and does not block on a FIFO (SF-18).
- On PostgreSQL, alert threshold counters are shared across server instances through the `rate_limits` table (SF-10, T-16;
  `docs/monitoring.md`). Verified on PGlite with a simulated second instance; on PostgreSQL in CI only; not verified across many real
  serverless instances.
- None of this is deployed: production is `main` at `e8678bb`.

## 2026-12-02

- Hooks SDK never follows a redirect from TEND; local test tooling reads redirects instead of following them (`9583f45`).

## 2026-12-01

- Fail-closed tool guard for the engineering agents, round 9: linear option rules, length caps, hook timeout wrapper, deny backstops, timing
  check by growth ratio (`06b3aee`, `c29d532`, `50abbed`, `e351624`). This guards the development workflow, not the product.
- CI gate: a watchdog names and stops hung test files; branch-protection checks pin the whole gate job (`c735832`, `afc29eb`, `a4ae41b`).
- Dependencies: `ws` 8.23.1 (GHSA-37g9-w4hg-h9qr), `cross-spawn` 7.1.2 (GHSA-ghv9-86vm-4v8m) (`a4ac342`, `2772b15`).
- Test policy: minimum test count raised from 658 to 763 (`7436f38`); later 798 (see Unreleased); it only goes up (`ci/test-policy.json`).

## 2026-11-30

- Branch protection bound to GitHub Actions checks, with a test of the file (`338f14f`, `docs/branch-protection-main.json`).
- Site-only proxy: prefetch headers no longer skip the filter; `noindex` on every site-only answer (`73f8c6c`, `src/lib/site-only.test.ts`).
- PostgreSQL CI: migration lock waits bounded, transaction timeouts validated, no leaked handles (`f7d5036`, `f21ebf7`, `a5f10fd`).
- Guard round 9: length caps, hook timeout wrapper, deny backstops (`b8a5fc8`); CI gate watchdog (`e6d0552`).
- Development guard: destructive PostgreSQL tools critical; secret variables in arguments (`b344010`, `bb8e0f0`, `461bc9b`, `330b494`).

## 2026-11-29

- Engineering team setup: fail-closed tool guard, team rules in `CLAUDE.md`, pinned agent worktrees (`08f8f55`, `ed3d643`).
- Site-only mode: `robots` disallows everything and lists no sitemap (`afa22ee`, `eff712a`).

## 2026-11-26 and 2026-11-27

- Deployment check inside Vercel verifies the real database targets read-only before any write, including a migrated database's
  ownership, row-level security, policies, runtime rights and tenant isolation (`c2b73bd`, `dc91060`, `972aab8`).
- Server refuses an unsafe database login before migrating; start-up and preflight name malformed database URLs (`511ed45`, `d584998`).
- Check-only builds (`DEPLOY_CHECK_ONLY`) stop after the deployment checks (`f701b00`, `93f1307`).
- Site-only showcase mode (`TEND_SITE_ONLY=1`): marketing pages only, no database, no secrets (`0a33fda`).

## 2026-11-22 (security integration, `17b8eb4`)

- Security review: threat model, claim-to-test matrix, findings (`e5ea4fa`, `docs/security-review-2026-11.md`; follow-up `2579145`).
- Two tenants tested on real PostgreSQL (views, ids, agent keys, concurrent cross-tenant spends) (`5a8634a`).
- Optional second factor for the admin sign-in (`9a68e26`); backup drill with three more checks (`70bda53`).
- CI: actions pinned to commit SHAs, gitleaks checksum-verified, gates wired into one aggregate check, tests that cannot be passed by
  skipping (`4832465`, `8b7c112`).
- CSP adjusted for the scroll lock and select menu, both tested in a browser (`911b13f`).

## Earlier hardening carried by the same integration (2026-11-18 to 2026-11-20)

- Database-enforced tenant isolation: row-level security on every tenant table, transaction-scoped signed tenant context (`e848b71`,
  `420d2b2`), audit chain fixed under RLS (`a467f02`).
- Tenant isolation matrix in CI, workspace daily quota, sanitized error logging, production embedded-database warning (`79645a0`, `c135624`).
- MCP proxy live test, SSRF test, harness exits non-zero on failure (`9fb54cc`).
