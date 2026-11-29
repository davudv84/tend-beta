#!/usr/bin/env node
// PreToolUse guard for every Claude Code session and agent in this repository (.claude/settings.json). It cannot make TEND less safe:
// it only adds "deny" (never allowed) and "ask" (needs the owner's approval) on top of Claude Code's own permissions. It fails closed:
// unreadable input or an error answers "deny". In unattended sessions (any permission_mode but default/plan) "ask" would be approved
// without the owner seeing it, so critical operations answer "deny" there. The lists mirror docs/dashboard-api.md (frozen paths) and CLAUDE.md (approval rules).
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

/** Security-sensitive paths: editing them needs approval (security policy, authentication, authorization, enforcement, gates). */
const SENSITIVE = [
  /^src\/server\//, /^src\/app\/api\//, /^src\/proxy\.ts$/, /^src\/lib\/(csp|site-only|store)\.ts$/, /^next\.config\.ts$/,
  /^examples\/hooks\//, /^examples\/python\//, /^examples\/claude-quickstart\/tend-client\.mjs$/, /^public\/sdk\//,
  /^\.github\//, /^\.zap\//, /^ci\//, /^scripts\/(deploy-check|check-production-config)\.mjs$/, /^scripts\/ci\//, /^redteam\//,
  /^DEPLOY_CHECK_ONLY$/, /^\.vercelignore$/, /^vercel\.json$/, /^package(-lock)?\.json$/, /^\.claude\//i, /^CLAUDE\.md$/i, /^AGENTS\.md$/i,
];
/** Never: secrets in files. */
const SECRET_FILE = /(^|\/)(\.env(\.[\w.-]+)?|\.vercel\/[^/]+|[^/]*\.pem|id_[a-z0-9]+)$/i;

const deny = (why) => ({ decision: "deny", why });
const ask = (why) => ({ decision: "ask", why });
const NEEDS_OWNER = "needs the owner; run in default permission mode so the owner is asked: ";

/** Attended = the owner sees every "ask". Anything else, also a missing or unknown mode, is unattended (fail closed). */
export const attended = (input) => ["default", "plan"].includes(input?.permission_mode);

/** Configuration the guard and the agents run on: in the live checkout only the owner changes it (worktrees may, via a reviewed PR). */
const CONFIG = /^(\.claude\/(settings(\.local)?\.json|hooks\/|agents\/)|CLAUDE\.md$|AGENTS\.md$)/i; // case-insensitive: macOS
// Tripwire, not a boundary: shell can always obfuscate a path (variables, globs, base64, a script written elsewhere).
const CONFIG_MENTION = /\.claude\/(settings|hooks|agents)|\bCLAUDE\.md|\bAGENTS\.md/i;
const WRITE_VERB = /(?<!-)>|\btee\b|\bsed\s+(-[a-z]*i|--in-place)|\bperl\s+-[a-z]*i|\bdd\b[^|;&]*\sof=|\b(mv|cp|rm|ln|chmod|truncate|install|patch|rsync)\s|\bgit\s+(checkout|restore|apply)\b|\b(python3?|node|ruby)\s+-[ec]\b/i;
/** rm -rf of build/cache dirs or /tmp/ only, nothing clever: routine work stays autonomous. */
const BUILD_DIR = /^(\.\/)?(\.next|build|out|coverage|node_modules\/\.cache)\/?$/;
// /tmp/ plus real name segments only: no "", "." or ".." segment, no glob, ~, $, quotes or shell syntax.
const tmpTarget = (t) => t.startsWith("/tmp/") && !/[\s*~$`;&|()<>\\'"]/.test(t) && t.slice(5).replace(/\/$/, "").split("/").every((x) => x && x !== "." && x !== "..");
const safeRm = (cmd) => { const m = /^\s*rm\s+((?:-\S+\s+)+)(.+?)\s*$/.exec(cmd); return !!m && !cmd.includes("..") && m[2].split(/\s+/).every((t) => BUILD_DIR.test(t) || tmpTarget(t)); };
/** The path itself, or its nearest existing parent resolved through symlinks plus the rest. */
function realAbs(abs) {
  const rest = [];
  for (let d = abs; ; d = path.dirname(d)) {
    try { return path.join(realpathSync(d), ...rest.reverse()); } catch { rest.push(path.basename(d)); }
    if (d === path.dirname(d)) return abs;
  }
}
const real = (p) => { try { return realpathSync(p); } catch { return p; } };

/** Repository-relative path, for the main checkout and any worktree (each has its own root). */
function gitRoot(abs, cwd) {
  let dir = path.dirname(abs);
  while (dir !== path.dirname(dir) && !existsSync(path.join(dir, ".git"))) dir = path.dirname(dir);
  return existsSync(path.join(dir, ".git")) ? dir : cwd;
}
export function repoPath(file, cwd = process.cwd()) {
  const abs = path.resolve(cwd, file);
  return path.relative(gitRoot(abs, cwd), abs).split(path.sep).join("/");
}
/** Is this file in the live project checkout (git root = CLAUDE_PROJECT_DIR, else cwd) and not in a separate worktree? */
function isLive(file, cwd) {
  const abs = real(path.resolve(cwd, file));
  return real(gitRoot(abs, real(cwd))) === real(process.env.CLAUDE_PROJECT_DIR || cwd);
}

const BASH_DENY = [
  [/\bgit\s+push\b[^|;&]*\s(\+?(refs\/heads\/)?(main|master)\b|[^\s:]+:(refs\/heads\/)?(main|master)\b)/, "pushing to main is never done by an agent: open a pull request"],
  [/\bgit\s+push\b[^|;&]*\s(--force\b|--force-with-lease\b|-f\b|--mirror\b|--delete\b|-d\b|\+\S)/, "force push, mirror and remote deletes are not allowed"],
  [/\bvercel\b[^|;&]*(--prod\b|\bpromote\b|\brollback\b|\benv\s+(pull|add|rm)\b)/, "production deploys and Vercel environment changes need the owner"],
  [/\b(cat|less|more|head|tail|bat|cp|scp|base64|xxd|strings|grep)\b[^|;&]*(^|\s|\/)\.env(\.[\w.-]+)?(\s|$)/, "reading .env files is not allowed"],
  [/\b(printenv|env)\s*($|\|)|\bexport\s+-p\b/, "dumping the environment can print secrets"],
];
const BASH_ASK = [
  [/\bgit\s+(merge|rebase|cherry-pick)\b/, "merging or rewriting history: confirm the target is not main"],
  [/\bgit\s+(reset\s+--hard|clean\s+-[a-z]*f|branch\s+-D|worktree\s+remove\s+--force|checkout\s+--\s|restore\s+\.)/, "destructive git command", true],
  [/\brm(?=\s)(?=[^|;&\n]*\s(-[a-z]*r[a-z]*|--recursive)(?=\s|$))(?=[^|;&\n]*\s(-[a-z]*f[a-z]*|--force)(?=\s|$))|\bfind\b[^|;&]*\s-delete\b|\bshred\b|\btruncate\s+-s/i, "destructive file command", (c) => !safeRm(c)],
  [/\b(drop\s+(table|database|schema|role|owned)|truncate\s+table|delete\s+from|alter\s+role|grant\s|revoke\s)/i, "database write or permission change", true],
  [/\b(psql|pg_dump|pg_restore|pg_ctl)\b|postgres(ql)?:\/\/(?![^/@\s]*@?(127\.0\.0\.1|localhost)[:/])/, "database command: confirm it targets a local test server, never production", true],
  [/\bgh\s+(pr\s+merge|api\b[^|;&]*(-X|--method)\s*(PUT|POST|PATCH|DELETE))|\bgh\s+(release|repo\s+(delete|edit))/, "GitHub write: merges, settings and releases need the owner", true],
  [/\bvercel\b/, "Vercel CLI: deployments need the owner", true],
  [/\bnpm\s+(install|i|add|uninstall|remove|update)\b(?!\s*$)|\bnpm\s+publish\b/, "dependency change: package.json is security-sensitive"],
];
const VERCEL_WRITE = /^mcp__Vercel__(create|edit|update|delete|remove|request_|assign|buy|cancel|patch|put|pause|unpause|approve|complete|start_rolling|invalidate|issue|activate|revoke|restore|stage|add_|upsert|replace|verify|rerequest|retry|accept|authorize|upload|write|run_session|kill|stop|extend|fork)/;
const GITHUB_WRITE = /^mcp__github__(merge_pull_request|enable_pr_auto_merge|push_files|create_or_update_file|delete_file|update_pull_request_branch|create_branch|create_repository|fork_repository|run_secret_scanning|actions_run_trigger)$/;

/** The decision for one PreToolUse input: { decision: "deny" | "ask" | "allow", why }. */
export function decide(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) || typeof input.tool_name !== "string" || !input.tool_name) return deny("guard could not read this call");
  const tool = input?.tool_name ?? "", ti = input?.tool_input ?? {}, cwd = input?.cwd ?? process.cwd();
  if (["Edit", "Write", "MultiEdit", "NotebookEdit", "Read"].includes(tool)) {
    const file = ti.file_path ?? ti.notebook_path ?? "";
    if (!file) return ask("no file path in the tool call");
    // Judge the path as given and as resolved through symlinks; the stricter answer wins.
    const abs = path.resolve(cwd, file), seen = [];
    for (const p of new Set([abs, realAbs(abs)])) {
      const rel = repoPath(p, cwd);
      if (SECRET_FILE.test(rel)) return deny(`${rel} may hold secrets`);
      if (tool === "Read") continue;
      if (CONFIG.test(rel) && !attended(input) && isLive(p, cwd)) return deny(NEEDS_OWNER + `${rel} is guard/agent configuration`);
      if (rel.startsWith("../")) seen.push(ask(`${rel} is outside this repository`));
      else if (SENSITIVE.some((re) => re.test(rel))) seen.push(ask(`${rel} is security-sensitive (CLAUDE.md): the owner approves this edit`));
    }
    if (seen.length) return seen[0];
    return { decision: "allow" };
  }
  if (tool === "Bash") {
    const cmd = String(ti.command ?? "");
    for (const [re, why] of BASH_DENY) if (re.test(cmd)) return deny(why);
    let first;
    for (const [re, why, crit] of BASH_ASK) if (re.test(cmd)) {
      if (!attended(input) && (typeof crit === "function" ? crit(cmd) : crit)) return deny(NEEDS_OWNER + why);
      first ??= ask(why);
    }
    if (CONFIG_MENTION.test(cmd) && WRITE_VERB.test(cmd)) return attended(input) ? first ?? ask("writes guard/agent configuration") : deny(NEEDS_OWNER + "writes guard/agent configuration");
    return first ?? { decision: "allow" };
  }
  if (VERCEL_WRITE.test(tool)) return attended(input) ? ask("Vercel change: deployments, settings and variables need the owner") : deny(NEEDS_OWNER + "Vercel change");
  if (GITHUB_WRITE.test(tool)) return attended(input) ? ask("GitHub write: merges and repository changes need the owner") : deny(NEEDS_OWNER + "GitHub write");
  return { decision: "allow" };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let out;
  try {
    const input = JSON.parse(readFileSync(0, "utf8"));
    const r = decide(input);
    out = r.decision === "allow" ? undefined : r;
  } catch (e) {
    out = deny(`guard could not check this call (${e.message.slice(0, 80)}): the mode is unknown, so denying instead of allowing`);
  }
  if (out) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: out.decision, permissionDecisionReason: `TEND guard: ${out.why}` } }));
  process.exit(0);
}
