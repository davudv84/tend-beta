// Create an agent worktree pinned to the Lead's commit (the Agent tool's isolation:"worktree" starts from a stale base).
//   node scripts/agent-worktree.mjs create <role>/<task> [--base <commit-ish>]   (base defaults to HEAD; refuses a dirty checkout without --base)
//   node scripts/agent-worktree.mjs verify <path> [--base <sha>]                 (HEAD must be the pin or a descendant; pin = tend-pin in the git dir)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const tryGit = (cwd, ...args) => { try { return git(cwd, ...args); } catch { return null; } };
const fail = (msg) => ({ code: 1, msg });

export function verify(wt, { base } = {}) {
  wt = path.resolve(wt);
  if (!fs.existsSync(wt) || tryGit(wt, "rev-parse", "--git-dir") === null) return fail(`fail ${wt} is not a git worktree`);
  const pinFile = path.resolve(wt, git(wt, "rev-parse", "--git-dir"), "tend-pin");
  let pin;
  if (base) pin = tryGit(wt, "rev-parse", "--verify", `${base}^{commit}`);
  else if (fs.existsSync(pinFile)) pin = fs.readFileSync(pinFile, "utf8").trim();
  if (!pin) return fail(`fail no pin for ${wt} (no --base and no tend-pin, or base does not resolve)`);
  const head = git(wt, "rev-parse", "HEAD");
  const branch = tryGit(wt, "symbolic-ref", "--short", "-q", "HEAD") ?? "(detached)";
  if (tryGit(wt, "merge-base", "--is-ancestor", pin, head) === null)
    return fail(`fail diverged ${branch}: HEAD ${head} does not contain pin ${pin} (merge-base ${tryGit(wt, "merge-base", pin, head) ?? "none"})`);
  const ahead = git(wt, "rev-list", "--count", `${pin}..${head}`);
  const dirty = git(wt, "status", "--porcelain").split("\n").filter(Boolean).length;
  return { code: 0, msg: `ok ${branch} ${head} (pin ${pin}, ${ahead} commits ahead)${dirty ? `; note: ${dirty} uncommitted change(s)` : ""}` };
}

export function create(spec, { base, cwd = process.cwd() } = {}) {
  if (!/^[a-z]+\/[a-z0-9-]+$/.test(spec ?? "")) return fail("fail invalid name, expected <role>/<task> matching ^[a-z]+/[a-z0-9-]+$");
  const repo = git(cwd, "rev-parse", "--show-toplevel");
  if (!base && git(repo, "status", "--porcelain", "--untracked-files=no"))
    return fail("fail checkout has uncommitted changes to tracked files; commit them or pass --base <commit-ish>");
  const sha = tryGit(repo, "rev-parse", "--verify", `${base ?? "HEAD"}^{commit}`);
  if (!sha) return fail(`fail base ${base} does not resolve to a commit`);
  const branch = `agent/${spec}`;
  const wt = path.join(repo, ".claude", "worktrees", spec.replace("/", "-"));
  const branchExists = tryGit(repo, "show-ref", "--verify", "--quiet", `refs/heads/${branch}`) !== null;
  if (fs.existsSync(wt)) return verify(wt, { base });
  if (branchExists) {
    // Branch exists without our path: find where it is checked out, never touch it.
    const m = git(repo, "worktree", "list", "--porcelain").split("\n\n").find((b) => b.includes(`branch refs/heads/${branch}`));
    const where = m?.match(/^worktree (.+)$/m)?.[1];
    return where ? verify(where, { base }) : fail(`fail branch ${branch} exists with no worktree; not touching it`);
  }
  git(repo, "worktree", "add", "-b", branch, wt, sha);
  fs.writeFileSync(path.resolve(wt, git(wt, "rev-parse", "--git-dir"), "tend-pin"), `${sha}\n`);
  return { code: 0, msg: `created ${wt}\nbranch ${branch}\nsha ${sha}` };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, arg, ...rest] = process.argv.slice(2);
  const i = rest.indexOf("--base");
  const base = i >= 0 ? rest[i + 1] : undefined;
  let r;
  try {
    r = cmd === "create" ? create(arg, { base }) : cmd === "verify" && arg ? verify(arg, { base }) : fail("usage: create <role>/<task> [--base <commit-ish>] | verify <path> [--base <sha>]");
  } catch (e) {
    r = fail(`fail ${String(e.stderr || e.message).trim()}`);
  }
  (r.code ? console.error : console.log)(r.msg);
  process.exit(r.code);
}
