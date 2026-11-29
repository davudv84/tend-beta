// The agent guard (.claude/hooks/guard.mjs): what an agent may do alone, what needs the owner, what never happens. Also runs the hook as
// Claude Code does (JSON on stdin) to prove the wiring and that it fails closed.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { decide } from "../../.claude/hooks/guard.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const edit = (file) => decide({ tool_name: "Edit", tool_input: { file_path: path.join(root, file) }, cwd: root }).decision;
const bash = (command) => decide({ tool_name: "Bash", tool_input: { command }, cwd: root }).decision;

test("GUARD-1 ordinary work is allowed: UI, copy, docs and tests outside the security paths", () => {
  for (const f of ["src/components/marketing/hero.tsx", "src/app/(site)/about/page.tsx", "src/i18n/en.ts", "src/app/robots.ts", "docs/operations.md", "src/lib/projection.test.ts", "scripts/vapid-keys.mjs"])
    assert.equal(edit(f), "allow", f);
  for (const c of ["npm test", "npx eslint", "git status", "git commit -m x", "git push -u origin agent/frontend/robots", "git worktree add ../w -b agent/x", "env -u VERCEL npm run build", "node --test src/lib/x.test.ts"])
    assert.equal(bash(c), "allow", c);
});

test("GUARD-2 security policy, authentication, authorization, enforcement and the gates need the owner", () => {
  for (const f of ["src/server/auth.ts", "src/server/rbac.ts", "src/server/db.ts", "src/app/api/v1/authorize/route.ts", "src/proxy.ts", "src/lib/csp.ts", "src/lib/site-only.ts",
    "next.config.ts", ".github/workflows/security.yml", "ci/test-policy.json", "scripts/deploy-check.mjs", "scripts/ci/test-gate.mjs", "redteam/attacks.ts", "DEPLOY_CHECK_ONLY",
    ".vercelignore", "vercel.json", "package.json", ".claude/settings.json", ".claude/hooks/guard.mjs", "CLAUDE.md", "examples/hooks/tend-hooks.mjs", "public/sdk/tend.mjs"])
    assert.equal(edit(f), "ask", f);
});

test("GUARD-3 secrets are never read or written, by file tools or by shell", () => {
  for (const f of [".env", ".env.local", ".env.preflight", ".vercel/project.json", "keys/server.pem"]) {
    assert.equal(decide({ tool_name: "Read", tool_input: { file_path: path.join(root, f) }, cwd: root }).decision, "deny", f);
    assert.equal(edit(f), "deny", f);
  }
  for (const c of ["cat .env", "head -5 .env.local", "printenv", "env | grep KEY", "export -p"]) assert.equal(bash(c), "deny", c);
});

// Built at run time: a literal URL with a password and a remote host trips the repository's secret scanners (tester-kit export check).
const remoteDb = ["postgres:", "//u:", "p".repeat(8), "@ep-x.aws.neon.tech/db"].join("");

test("GUARD-4 main, history and production are never touched by an agent; destructive and database commands need the owner", () => {
  for (const c of ["git push origin main", "git push origin HEAD:main", "git push origin feature:refs/heads/main", "git push --force origin agent/x", "git push -f", "git push origin +agent/x",
    "git push origin --delete agent/x", "vercel --prod", "vercel deploy --prod", "vercel promote dpl_x", "vercel env pull .env"])
    assert.equal(bash(c), "deny", c);
  for (const c of ["git merge agent/frontend/x", "git rebase main", "git reset --hard HEAD~1", "git clean -fdx", "git branch -D x", "rm -rf build", "psql \"$DATABASE_URL\"",
    `node x.mjs ${remoteDb}`, "echo 'DROP TABLE agents'", "gh pr merge 5", "gh api -X PUT repos/o/r/branches/main/protection", "vercel deploy", "npm install left-pad"])
    assert.equal(bash(c), "ask", c);
  assert.equal(bash("node scripts/x.mjs postgres://tend_test@127.0.0.1:54329/postgres"), "allow", "the local test server is fine");
});

test("GUARD-5 Vercel and GitHub writes through tools need the owner; reads do not", () => {
  for (const t of ["mcp__Vercel__create_deployment", "mcp__Vercel__update_project", "mcp__Vercel__request_promote", "mcp__Vercel__create_project_env", "mcp__github__merge_pull_request", "mcp__github__push_files"])
    assert.equal(decide({ tool_name: t, tool_input: {} }).decision, "ask", t);
  for (const t of ["mcp__Vercel__get_deployment", "mcp__Vercel__list_deployments", "mcp__github__pull_request_read", "mcp__github__create_pull_request"])
    assert.equal(decide({ tool_name: t, tool_input: {} }).decision, "allow", t);
});

test("GUARD-6 the hook speaks Claude Code's protocol, and fails closed on input it cannot read", () => {
  const run = (stdin) => spawnSync(process.execPath, [path.join(root, ".claude/hooks/guard.mjs")], { input: stdin, encoding: "utf8" });
  const denied = JSON.parse(run(JSON.stringify({ tool_name: "Bash", tool_input: { command: "git push origin main" }, cwd: root })).stdout);
  assert.equal(denied.hookSpecificOutput.hookEventName, "PreToolUse");
  assert.equal(denied.hookSpecificOutput.permissionDecision, "deny");
  assert.equal(run(JSON.stringify({ tool_name: "Bash", tool_input: { command: "npm test" }, cwd: root })).stdout, "", "allowed calls add nothing");
  const broken = run("not json");
  assert.equal(broken.status, 0);
  assert.equal(JSON.parse(broken.stdout).hookSpecificOutput.permissionDecision, "ask", "an unreadable call is asked about, never allowed");
});
