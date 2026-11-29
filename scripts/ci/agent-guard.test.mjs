// The agent guard (.claude/hooks/guard.mjs): what an agent may do alone, what needs the owner, what never happens. Also runs the hook as
// Claude Code does (JSON on stdin) to prove the wiring and that it fails closed.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { attended, decide } from "../../.claude/hooks/guard.mjs";

const root = path.resolve(import.meta.dirname, "../..");
// GUARD-1..6 run attended (the owner sees every "ask"); GUARD-7+ vary the permission mode.
const edit = (file, permission_mode = "default") => decide({ tool_name: "Edit", tool_input: { file_path: path.join(root, file) }, cwd: root, permission_mode }).decision;
const bash = (command, permission_mode = "default") => decide({ tool_name: "Bash", tool_input: { command }, cwd: root, permission_mode }).decision;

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
    assert.equal(decide({ tool_name: t, tool_input: {}, permission_mode: "default" }).decision, "ask", t);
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
  assert.equal(JSON.parse(broken.stdout).hookSpecificOutput.permissionDecision, "deny", "an unreadable call is denied (the mode is unknown), never allowed");
});

const UNATTENDED = ["auto", "acceptEdits", "bypassPermissions", "dontAsk", null, "bogus"]; // null: the helpers default undefined to "default";
const ATTENDED = ["default", "plan"];
const mcp = (tool_name, permission_mode) => decide({ tool_name, tool_input: {}, permission_mode }).decision;

test("GUARD-7 attended means exactly default or plan", () => {
  for (const m of ATTENDED) assert.equal(attended({ permission_mode: m }), true, m);
  for (const m of UNATTENDED) assert.equal(attended({ permission_mode: m }), false, String(m));
  assert.equal(attended(undefined), false);
  assert.equal(attended({}), false, "a missing mode");
  assert.equal(decide({ tool_name: "Bash", tool_input: { command: "vercel deploy" }, cwd: root }).decision, "deny", "a missing mode");
});

test("GUARD-8 critical commands are asked about when attended and denied when unattended", () => {
  const critical = ["psql \"$DATABASE_URL\"", `node x.mjs ${remoteDb}`, "echo 'DROP TABLE agents'", "vercel deploy", "gh pr merge 5", "gh api -X PUT repos/o/r/branches/main/protection",
    "gh release create v1", "gh repo delete o/r", "git reset --hard HEAD~1", "git clean -fdx", "git branch -D x", "git worktree remove --force w", "git checkout -- x", "git restore .",
    "rm -rf src", "rm -rf build ../x", "find . -delete", "shred f", "truncate -s 0 f", "git merge x && rm -rf /"];
  for (const c of critical) {
    for (const m of ATTENDED) assert.equal(bash(c, m), "ask", `${m}: ${c}`);
    for (const m of UNATTENDED) assert.equal(bash(c, m), "deny", `${m}: ${c}`);
  }
  for (const t of ["mcp__Vercel__create_deployment", "mcp__github__merge_pull_request"]) {
    for (const m of ATTENDED) assert.equal(mcp(t, m), "ask", `${m}: ${t}`);
    for (const m of UNATTENDED) assert.equal(mcp(t, m), "deny", `${m}: ${t}`);
  }
});

test("GUARD-9 routine work stays autonomous in an unattended session", () => {
  for (const f of ["src/components/marketing/hero.tsx", "docs/operations.md", "src/lib/projection.test.ts"]) assert.equal(edit(f, "auto"), "allow", f);
  for (const c of ["npm test", "git status", "git commit -m x", "git push -u origin agent/x", "node scripts/x.mjs postgres://tend_test@127.0.0.1:54329/postgres", "git commit -m 'CLAUDE.md -> notes'"])
    assert.equal(bash(c, "auto"), "allow", c);
  for (const c of ["git merge agent/x", "git rebase main", "npm install left-pad", "rm -rf .next", "rm -rf ./build", "rm -rf node_modules/.cache", "rm -rf /tmp/x", "rm -rf coverage out"])
    assert.equal(bash(c, "auto"), "ask", c);
  assert.equal(edit("src/server/auth.ts", "auto"), "ask", "other sensitive sources reach main only through a reviewed PR");
  for (const c of ["rm -rf ../x", "rm -rf $HOME", "rm -rf *", "rm -rf ~", "rm -rf /tmp/../etc", "rm -rf build; rm -rf /", "rm -rf /tmp/*"]) assert.equal(bash(c, "auto"), "deny", c);
});

test("GUARD-10 guard and agent configuration is the owner's in the live checkout, editable in a worktree", () => {
  const files = [".claude/settings.json", ".claude/settings.local.json", ".claude/hooks/guard.mjs", ".claude/agents/x.md", "CLAUDE.md", "AGENTS.md"];
  const live = mkdtempSync(path.join(os.tmpdir(), "guard-live-")), wt = path.join(live, ".claude/worktrees/w");
  mkdirSync(path.join(live, ".git")); mkdirSync(wt, { recursive: true }); writeFileSync(path.join(wt, ".git"), "gitdir: x");
  const saved = process.env.CLAUDE_PROJECT_DIR;
  process.env.CLAUDE_PROJECT_DIR = live;
  try {
    const at = (dir, f, permission_mode) => decide({ tool_name: "Write", tool_input: { file_path: path.join(dir, f) }, cwd: dir, permission_mode }).decision;
    for (const f of files) {
      for (const m of ATTENDED) assert.equal(at(live, f, m), "ask", `live ${m} ${f}`);
      for (const m of UNATTENDED) { assert.equal(at(live, f, m), "deny", `live ${m} ${f}`); assert.equal(at(wt, f, m), "ask", `worktree ${m} ${f}`); }
    }
    delete process.env.CLAUDE_PROJECT_DIR; // falls back to cwd
    assert.equal(at(live, "CLAUDE.md", "auto"), "deny");
  } finally {
    if (saved === undefined) delete process.env.CLAUDE_PROJECT_DIR; else process.env.CLAUDE_PROJECT_DIR = saved;
    rmSync(live, { recursive: true, force: true });
  }
});

test("GUARD-11 shell writes to guard and agent configuration are a tripwire: asked when attended, denied when unattended", () => {
  for (const c of ["echo x > .claude/settings.json", "sed -i s/a/b/ .claude/hooks/guard.mjs", "cp /tmp/x .claude/agents/a.md", "tee CLAUDE.md < x", "git checkout main -- AGENTS.md", "rm .claude/settings.local.json"]) {
    assert.equal(bash(c, "default"), "ask", c);
    for (const m of UNATTENDED) assert.equal(bash(c, m), "deny", `${m}: ${c}`);
  }
  for (const c of ["cat CLAUDE.md", "grep x .claude/hooks/guard.mjs", "git add CLAUDE.md"]) assert.equal(bash(c, "auto"), "allow", c);
});

test("GUARD-12 the CLI denies unreadable input and unattended critical calls end to end", () => {
  const run = (stdin) => spawnSync(process.execPath, [path.join(root, ".claude/hooks/guard.mjs")], { input: stdin, encoding: "utf8" });
  const verdict = (stdin) => JSON.parse(run(stdin).stdout).hookSpecificOutput.permissionDecision;
  assert.equal(verdict("garbage {"), "deny");
  assert.equal(verdict(""), "deny");
  const vercel = (permission_mode) => JSON.stringify({ tool_name: "Bash", tool_input: { command: "vercel deploy" }, cwd: root, permission_mode });
  assert.equal(verdict(vercel("auto")), "deny");
  assert.equal(verdict(vercel("default")), "ask");
});

test("GUARD-13 rm is destructive in every spelling of recursive+force; the safe exemption accepts the same spellings", () => {
  for (const f of ["-Rf", "-R -f", "-r -f", "-fR", "--recursive --force", "--force --recursive", "-r --force", "-rf"]) {
    assert.equal(bash(`rm ${f} /`), "ask", f);
    assert.equal(bash(`rm ${f} /`, "auto"), "deny", f);
    assert.equal(bash(`rm ${f} .next`, "auto"), "ask", `${f} .next`);
  }
  for (const c of ["rm -f x", "rm --force x", "rm -r x", "rm x"]) assert.equal(bash(c), "allow", c);
});

test("GUARD-14 only a real name under /tmp/ is exempt", () => {
  for (const t of ["/tmp//", "/tmp/.", "/tmp/./", "/tmp/x/..", "/tmp/", "/tmp/x//y", "/tmp/./x", "/tmp"]) assert.equal(bash(`rm -rf ${t}`, "auto"), "deny", t);
  for (const t of ["/tmp/x", "/tmp/x/y/", "/tmp/.hidden"]) assert.equal(bash(`rm -rf ${t}`, "auto"), "ask", t);
});

test("GUARD-15 paths are judged as given and as resolved through symlinks, case-insensitively", () => {
  const live = mkdtempSync(path.join(os.tmpdir(), "guard-sym-")), saved = process.env.CLAUDE_PROJECT_DIR;
  mkdirSync(path.join(live, ".git")); mkdirSync(path.join(live, ".claude")); mkdirSync(path.join(live, "docs"));
  for (const f of ["CLAUDE.md", ".env", ".claude/settings.json"]) writeFileSync(path.join(live, f), "x");
  for (const [l, t] of [["docs/a.md", "CLAUDE.md"], ["docs/b.txt", ".env"], ["docs/c.json", ".claude/settings.json"]]) symlinkSync(path.join(live, t), path.join(live, l));
  symlinkSync(path.join(live, ".claude"), path.join(live, "docs/dir"));
  process.env.CLAUDE_PROJECT_DIR = live;
  try {
    const at = (tool, f, permission_mode) => decide({ tool_name: tool, tool_input: { file_path: path.join(live, f) }, cwd: live, permission_mode }).decision;
    for (const f of ["docs/a.md", "docs/c.json", "docs/dir/settings.json"]) {
      assert.equal(at("Write", f, "auto"), "deny", f);
      assert.equal(at("Write", f, "default"), "ask", f);
    }
    assert.equal(at("Write", "docs/dir/new.json", "default"), "ask", "a new file under a symlinked .claude/");
    assert.equal(at("Read", "docs/b.txt", "default"), "deny", "a symlink to .env");
    assert.equal(at("Write", "docs/b.txt", "default"), "deny");
    for (const f of ["claude.md", ".Claude/Settings.json", "agents.MD"]) { assert.equal(at("Write", f, "auto"), "deny", f); assert.equal(at("Write", f, "default"), "ask", f); }
  } finally {
    if (saved === undefined) delete process.env.CLAUDE_PROJECT_DIR; else process.env.CLAUDE_PROJECT_DIR = saved;
    rmSync(live, { recursive: true, force: true });
  }
});

test("GUARD-16 the shell tripwire knows more writers, spellings and case", () => {
  for (const c of ["sed --in-place s/a/b/ CLAUDE.md", "perl -pi -e s/a/b/ AGENTS.md", "dd if=x of=.claude/settings.json", "install x .claude/hooks/guard.mjs", "git apply p.diff .claude/hooks/guard.mjs",
    "patch .claude/agents/a.md p.diff", "rsync x/ .claude/hooks", "python3 -c 'open(\"CLAUDE.md\",\"w\")'", "node -e 'x' .claude/settings.json", "ruby -e x AGENTS.md", "rm -r .claude/hooks", "cp x .CLAUDE/Hooks/g.mjs", "echo x > claude.md"]) {
    assert.equal(bash(c, "default"), "ask", c);
    assert.equal(bash(c, "auto"), "deny", c);
  }
});

test("GUARD-17 a call that is not an object with a tool name is denied, in every mode", () => {
  for (const i of [null, undefined, [], "x", 5, {}, { tool_name: "" }, { tool_name: 3 }, { tool_name: "Bash", permission_mode: "default" }.tool_name && []])
    assert.equal(decide(i).decision, "deny", JSON.stringify(i));
  assert.equal(decide({ tool_name: "Bash", tool_input: { command: "npm test" }, permission_mode: "default" }).decision, "allow");
});
