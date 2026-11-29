#!/usr/bin/env node
// PreToolUse guard for every Claude Code session and agent in this repository (.claude/settings.json). It cannot make TEND less safe:
// it only adds "deny" (never allowed) and "ask" (needs the owner's approval) on top of Claude Code's own permissions. It fails closed:
// unreadable input or an error answers "ask". The lists mirror docs/dashboard-api.md (frozen paths) and CLAUDE.md (approval rules).
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/** Security-sensitive paths: editing them needs approval (security policy, authentication, authorization, enforcement, gates). */
const SENSITIVE = [
  /^src\/server\//, /^src\/app\/api\//, /^src\/proxy\.ts$/, /^src\/lib\/(csp|site-only|store)\.ts$/, /^next\.config\.ts$/,
  /^examples\/hooks\//, /^examples\/python\//, /^examples\/claude-quickstart\/tend-client\.mjs$/, /^public\/sdk\//,
  /^\.github\//, /^\.zap\//, /^ci\//, /^scripts\/(deploy-check|check-production-config)\.mjs$/, /^scripts\/ci\//, /^redteam\//,
  /^DEPLOY_CHECK_ONLY$/, /^\.vercelignore$/, /^vercel\.json$/, /^package(-lock)?\.json$/, /^\.claude\//, /^CLAUDE\.md$/, /^AGENTS\.md$/,
];
/** Never: secrets in files. */
const SECRET_FILE = /(^|\/)(\.env(\.[\w.-]+)?|\.vercel\/[^/]+|[^/]*\.pem|id_[a-z0-9]+)$/i;

const deny = (why) => ({ decision: "deny", why });
const ask = (why) => ({ decision: "ask", why });

/** Repository-relative path, for the main checkout and any worktree (each has its own root). */
export function repoPath(file, cwd = process.cwd()) {
  let abs = path.resolve(cwd, file), dir = path.dirname(abs);
  while (dir !== path.dirname(dir) && !existsSync(path.join(dir, ".git"))) dir = path.dirname(dir);
  return path.relative(existsSync(path.join(dir, ".git")) ? dir : cwd, abs).split(path.sep).join("/");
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
  [/\bgit\s+(reset\s+--hard|clean\s+-[a-z]*f|branch\s+-D|worktree\s+remove\s+--force|checkout\s+--\s|restore\s+\.)/, "destructive git command"],
  [/\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r|\bfind\b[^|;&]*\s-delete\b|\bshred\b|\btruncate\s+-s/, "destructive file command"],
  [/\b(drop\s+(table|database|schema|role|owned)|truncate\s+table|delete\s+from|alter\s+role|grant\s|revoke\s)/i, "database write or permission change"],
  [/\b(psql|pg_dump|pg_restore|pg_ctl)\b|postgres(ql)?:\/\/(?![^/@\s]*@?(127\.0\.0\.1|localhost)[:/])/, "database command: confirm it targets a local test server, never production"],
  [/\bgh\s+(pr\s+merge|api\b[^|;&]*(-X|--method)\s*(PUT|POST|PATCH|DELETE))|\bgh\s+(release|repo\s+(delete|edit))/, "GitHub write: merges, settings and releases need the owner"],
  [/\bvercel\b/, "Vercel CLI: deployments need the owner"],
  [/\bnpm\s+(install|i|add|uninstall|remove|update)\b(?!\s*$)|\bnpm\s+publish\b/, "dependency change: package.json is security-sensitive"],
];
const VERCEL_WRITE = /^mcp__Vercel__(create|edit|update|delete|remove|request_|assign|buy|cancel|patch|put|pause|unpause|approve|complete|start_rolling|invalidate|issue|activate|revoke|restore|stage|add_|upsert|replace|verify|rerequest|retry|accept|authorize|upload|write|run_session|kill|stop|extend|fork)/;
const GITHUB_WRITE = /^mcp__github__(merge_pull_request|enable_pr_auto_merge|push_files|create_or_update_file|delete_file|update_pull_request_branch|create_branch|create_repository|fork_repository|run_secret_scanning|actions_run_trigger)$/;

/** The decision for one PreToolUse input: { decision: "deny" | "ask" | "allow", why }. */
export function decide(input) {
  const tool = input?.tool_name ?? "", ti = input?.tool_input ?? {}, cwd = input?.cwd ?? process.cwd();
  if (["Edit", "Write", "MultiEdit", "NotebookEdit", "Read"].includes(tool)) {
    const file = ti.file_path ?? ti.notebook_path ?? "";
    if (!file) return ask("no file path in the tool call");
    const rel = repoPath(file, cwd);
    if (SECRET_FILE.test(rel)) return deny(`${rel} may hold secrets`);
    if (tool === "Read") return { decision: "allow" };
    if (rel.startsWith("../")) return ask(`${rel} is outside this repository`);
    if (SENSITIVE.some((re) => re.test(rel))) return ask(`${rel} is security-sensitive (CLAUDE.md): the owner approves this edit`);
    return { decision: "allow" };
  }
  if (tool === "Bash") {
    const cmd = String(ti.command ?? "");
    for (const [re, why] of BASH_DENY) if (re.test(cmd)) return deny(why);
    for (const [re, why] of BASH_ASK) if (re.test(cmd)) return ask(why);
    return { decision: "allow" };
  }
  if (VERCEL_WRITE.test(tool)) return ask("Vercel change: deployments, settings and variables need the owner");
  if (GITHUB_WRITE.test(tool)) return ask("GitHub write: merges and repository changes need the owner");
  return { decision: "allow" };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let out;
  try {
    const input = JSON.parse(readFileSync(0, "utf8"));
    const r = decide(input);
    out = r.decision === "allow" ? undefined : r;
  } catch (e) {
    out = ask(`guard could not check this call (${e.message.slice(0, 80)}): asking instead of allowing`);
  }
  if (out) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: out.decision, permissionDecisionReason: `TEND guard: ${out.why}` } }));
  process.exit(0);
}
