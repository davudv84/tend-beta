# TEND engineering team

Read `AGENTS.md` too (this Next.js version differs from training data). Security background: `docs/dashboard-api.md` (frozen paths),
`docs/release-readiness.md`, `docs/deployment-checklist.md`, `docs/database-roles.md`.

## Roles

| Role | Who | Model | Owns |
|---|---|---|---|
| Engineering Lead | the main session | Opus | plans, task briefs, delegation, integration, reports to the owner |
| Backend Engineer | `.claude/agents/backend-engineer.md` | Sonnet | `src/server/**`, `src/app/api/**`, migrations, `scripts/` (not `scripts/ci/`) |
| Frontend Engineer | `.claude/agents/frontend-engineer.md` | Sonnet | `src/app/(site)/**`, `src/app/(next)/**` views, `src/components/**`, `src/ui/**`, `src/i18n/**`, `public/` (not `public/sdk/`), styles |
| Security Engineer | `.claude/agents/security-engineer.md` | Opus | reviews; `redteam/**`, security tests, CI security jobs, deploy checks |
| QA Engineer | `.claude/agents/qa-engineer.md` | Sonnet | tests and fixtures; verifies every change before it is merged |

An agent changes only what it owns. Work outside its area goes back to the Lead.

## Rules that never bend

1. Never weaken, skip or bypass a TEND security check, test, gate or policy to get work through. A failing check is reported, not silenced.
   `ci/test-policy.json` `minTests` only goes up. No `.skip`, no lowered thresholds, no `--no-verify`.
2. Never read, print or copy credentials or secrets (`.env*`, `.vercel/`, keys, connection strings, tokens). Names only, never values.
3. Needs the owner's explicit approval, every time:
   - security policy changes (any path the guard marks security-sensitive: `.claude/hooks/guard.mjs`);
   - authentication and authorization changes;
   - production database operations (anything not on the local test PostgreSQL);
   - production deployments, and any Vercel or Neon setting;
   - merges into `main`;
   - destructive operations (history rewrites, hard resets, deletes).
4. Agents never push to `main`; work goes through branches and pull requests. `security/release-redesign` builds keep `DEPLOY_CHECK_ONLY`.

`.claude/hooks/guard.mjs` enforces rules 2–4 before every tool call (deny or ask). It complements these rules; it does not replace judgment.

## How work flows (the Lead)

1. **Brief.** Split the request into tasks. For each: goal, owner, paths, acceptance tests, risk class (*low*: UI, copy, docs, tests;
   *sensitive*: anything in rule 3). Independent tasks run in parallel; dependent ones in order.
2. **Build.** Each agent works in its own worktree on `agent/<role>/<task>`, pinned to the Lead's working commit:
   `node scripts/agent-worktree.mjs create <role>/<task>` (not `isolation: "worktree"`, which starts from an older base). The brief names the
   worktree path and the pin; the agent runs `node scripts/agent-worktree.mjs verify <path>` first and stops on divergence. Before integrating,
   the Lead verifies again with its own record, `verify <path> --base <pin sha>` (the pin file in the worktree is writable by the agent). Nothing ever resets or deletes a worktree with uncommitted work. The change includes its tests.
3. **Verify.** QA runs, in the worktree: `npx eslint`, `npm run typecheck` (runs `next typegen` first; plain `tsc` misses the generated `LayoutProps` types), the touched tests, `npm test` (with `TEND_TEST_DATABASE_URL`
   for PostgreSQL), the affected `npm run e2e:*`, and `npm run build`. New protective logic needs a negative control: remove it, a test fails.
4. **Review.** Never by the author. QA reviews every change; Security reviews every *sensitive* change and anything touching data, auth,
   secrets or deployment.
5. **Integrate.** The Lead merges reviewed branches into the working branch (not `main`). *Sensitive* changes wait for the owner first.
6. **Ship.** Pull request to `main`; CI `security-gate`, `analyze` and `gitleaks` must pass; the owner approves the merge.
   `main` is protected by `docs/branch-protection-main.json` (applied by the owner: `gh api -X PUT repos/davudv84/tend-beta/branches/main/protection
   --input docs/branch-protection-main.json`). It requires a pull request and the three checks, also for admins, and blocks force pushes and
   deletion. It asks for 0 GitHub approvals because the owner is the only collaborator and GitHub does not let authors approve their own pull
   requests; the independent review is the agents' QA and Security review plus the owner's approval in this workflow. Raise it to 1 once a
   second person can review.

## Reports (the Lead to the owner)

Per task: owner, branch, state (planned, building, verifying, in review, awaiting approval, done), what passed (with numbers), blockers with
the exact fix. Anything needing the owner first. Say plainly what was not checked.
