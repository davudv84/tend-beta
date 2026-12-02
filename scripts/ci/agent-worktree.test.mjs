// scripts/agent-worktree.mjs: worktrees pinned to the Lead's commit, and a check that they stay on it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { create, verify } from "../agent-worktree.mjs";

const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8" }).trim();
let tmp, repo, first, tip;
before(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "tend-wt-")));
  repo = path.join(tmp, "repo");
  fs.mkdirSync(repo);
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.email", "t@example.invalid");
  git(repo, "config", "user.name", "T");
  git(repo, "config", "commit.gpgsign", "false");
  for (const f of ["a", "b"]) { fs.writeFileSync(path.join(repo, f), f); git(repo, "add", f); git(repo, "commit", "-qm", f); if (f === "a") first = git(repo, "rev-parse", "HEAD"); }
  tip = git(repo, "rev-parse", "HEAD");
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const wtPath = (n) => path.join(repo, ".claude", "worktrees", n);

test("WT-1 create pins to HEAD, records tend-pin in the git dir, verify is ok; new commits stay ok and count as ahead", () => {
  const r = create("backend/pin", { cwd: repo });
  assert.equal(r.code, 0, r.msg);
  const wt = wtPath("backend-pin");
  assert.equal(git(wt, "rev-parse", "HEAD"), tip);
  assert.equal(fs.readFileSync(path.resolve(wt, git(wt, "rev-parse", "--git-dir"), "tend-pin"), "utf8").trim(), tip);
  assert.ok(!fs.existsSync(path.join(wt, "tend-pin")));
  assert.match(verify(wt).msg, /^ok agent\/backend\/pin \w+ \(pin \w+, 0 commits ahead\)/);
  fs.writeFileSync(path.join(wt, "c"), "c"); git(wt, "add", "c"); git(wt, "commit", "-qm", "c");
  const v = verify(wt);
  assert.equal(v.code, 0);
  assert.match(v.msg, /1 commits ahead/);
});

test("WT-2 a worktree whose HEAD does not contain the pin is reported as diverged", () => {
  git(repo, "checkout", "-q", "-b", "side", first);
  fs.writeFileSync(path.join(repo, "s"), "s"); git(repo, "add", "s"); git(repo, "commit", "-qm", "s");
  const side = git(repo, "rev-parse", "HEAD");
  git(repo, "checkout", "-q", "main");
  const r = create("backend/stale", { cwd: repo, base: side });
  assert.equal(r.code, 0, r.msg);
  const v = verify(wtPath("backend-stale"), { base: tip });
  assert.equal(v.code, 1);
  assert.match(v.msg, /diverged/);
  assert.ok(v.msg.includes(side) && v.msg.includes(tip) && v.msg.includes(first));
});

test("WT-3 create on an existing worktree does not touch it (uncommitted work survives) and returns verify's result", () => {
  const wt = wtPath("backend-pin");
  fs.writeFileSync(path.join(wt, "a"), "edited");
  const before = git(wt, "rev-parse", "HEAD");
  const r = create("backend/pin", { cwd: repo });
  assert.equal(r.code, 0);
  assert.match(r.msg, /note: 1 uncommitted/);
  assert.equal(fs.readFileSync(path.join(wt, "a"), "utf8"), "edited");
  assert.equal(git(wt, "rev-parse", "HEAD"), before);
});

test("WT-4 invalid names are refused; a dirty checkout without --base is refused", () => {
  for (const n of ["backend", "Backend/x", "backend/X", "backend/a_b", "../x/y", "a/b/c", ""]) assert.equal(create(n, { cwd: repo }).code, 1, n);
  assert.ok(!fs.existsSync(path.join(repo, ".claude", "worktrees", "backend-a_b")));
  fs.writeFileSync(path.join(repo, "a"), "dirty");
  const r = create("backend/dirty", { cwd: repo });
  assert.equal(r.code, 1);
  assert.match(r.msg, /uncommitted/);
  assert.ok(!fs.existsSync(wtPath("backend-dirty")));
  assert.equal(create("backend/dirty", { cwd: repo, base: tip }).code, 0);
  git(repo, "checkout", "--", "a");
});

test("WT-5 verify fails without a pin", () => {
  assert.equal(verify(repo).code, 1);
  assert.match(verify(repo).msg, /no pin/);
});
