#!/usr/bin/env node
// PreToolUse guard for every Claude Code session and agent in this repository (.claude/settings.json). It cannot make TEND less safe:
// it only adds "deny" (never allowed) and "ask" (needs the owner's approval) on top of Claude Code's own permissions. It fails closed:
// unreadable input or an error answers "deny". In unattended sessions (any permission_mode but default/plan) "ask" would be approved
// without the owner seeing it, so critical operations answer "deny" there. The lists mirror docs/dashboard-api.md (frozen paths) and CLAUDE.md (approval rules).
import { lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";

/** Security-sensitive paths: editing them needs approval (security policy, authentication, authorization, enforcement, gates). */
const SENSITIVE = [
  /^src\/server\//, /^src\/app\/api\//, /^src\/proxy\.ts$/, /^src\/lib\/(csp|site-only|store)\.ts$/, /^next\.config\.ts$/,
  /^examples\/hooks\//, /^examples\/python\//, /^examples\/claude-quickstart\/tend-client\.mjs$/, /^public\/sdk\//,
  /^\.github\//, /^\.zap\//, /^ci\//, /^scripts\/(deploy-check|check-production-config)\.mjs$/, /^scripts\/ci\//, /^redteam\//,
  /^DEPLOY_CHECK_ONLY$/, /^\.vercelignore$/, /^vercel\.json$/, /^package(-lock)?\.json$/, /^\.claude\//i, /^CLAUDE\.md$/i, /^AGENTS\.md$/i, /^\.git\//, /^\.mcp\.json$/, /^\.husky\//, /^\.npmrc$/,
];
/** Never: secrets in files. */
const SECRET_FILE = /(^|\/)(\.env(?!\.(example|sample|template)$)(\.[\w.-]+)?|\.vercel\/[^/]+|[^/]*\.pem|id_[a-z0-9]+|\.credentials\.json|\.config\/gh\/hosts\.yml|\.git-credentials|\.netrc|\.pgpass|\.npmrc|\.docker\/config\.json|\.aws\/credentials|\.(?:ssh|gnupg|kube)\/.+)$/i;

const deny = (why) => ({ decision: "deny", why });
const ask = (why) => ({ decision: "ask", why });
// The Bash regexes are up to quadratic in the command length: a 90 KB command took > 10 s, and Claude Code lets the call through when a hook
// times out. Longer input is not checked at all: the owner sees it, unattended sessions never run it. Same for paths, globs and names.
const MAX_COMMAND = 12_000, MAX_PATH = 4096, MAX_NAME = 512;
const NEEDS_OWNER = "needs the owner; run in default permission mode so the owner is asked: ";

/** Attended = the owner sees every "ask". Anything else, also a missing or unknown mode, is unattended (fail closed). */
export const attended = (input) => ["default", "plan"].includes(input?.permission_mode);

/** Configuration the guard and the agents run on: in the live checkout only the owner changes it (worktrees may, via a reviewed PR). */
const CONFIG = /^(\.claude\/(settings(\.local)?\.json|hooks\/|agents\/|commands\/|skills\/)|CLAUDE\.md$|AGENTS\.md$|\.git\/|\.mcp\.json$|\.husky\/|\.npmrc$)/i; // case-insensitive: macOS
// Tripwire, not a boundary: shell can always obfuscate a path (variables, globs, base64, a script written elsewhere).
const CONFIG_MENTION = /\/etc\/claude-code|(~|\$HOME|\$\{HOME\}|\/root|\/home\/[^\s\/]+)\/\.claude\b|\.claude\/(settings|hooks|agents|commands|skills)|\bCLAUDE\.md|\bAGENTS\.md|\.git\/(hooks|config)|core\.(hooksPath|fsmonitor)|\.mcp\.json|\.husky\b|\.npmrc/i;
const WRITE_VERB = /(?<!-)>|\btee\b|\bsed\s+(-[a-z]*i|--in-place)|\bperl\s+-[a-z]*i|\bdd\b[^|;&]*\sof=|\b(mv|cp|rm|ln|mkdir|chmod|truncate|install|patch|rsync)\s|\bgit\s+(checkout|restore|apply|config)\b|\b(python3?|node|ruby)\s+-[ec]\b/i;
/** rm -rf of build/cache dirs or /tmp/ only, nothing clever: routine work stays autonomous. */
const BUILD_DIR = /^(\.\/)?(\.next|build|out|coverage|node_modules\/\.cache)\/?$/;
// /tmp/ plus real name segments only: no "", "." or ".." segment, no glob, ~, $, quotes or shell syntax.
const tmpTarget = (t) => t.startsWith("/tmp/") && !/[\s*~$`;&|()<>\\'"]/.test(t) && t.slice(5).replace(/\/$/, "").split("/").every((x) => x && x !== "." && x !== "..");
const safeRm = (cmd) => { const m = /^\s*rm\s+((?:-\S+\s+)+)(.+?)\s*$/.exec(cmd); return !!m && !cmd.includes("..") && m[2].split(/\s+/).every((t) => BUILD_DIR.test(t) || tmpTarget(t)); };
/** Follow every component through symlinks (dangling ones too, and ../ after a link is taken from the link's target); null if it cannot be resolved. */
function realAbs(file) {
  let cur = path.parse(file).root, queue = file.slice(cur.length).split("/"), hops = 0;
  while (queue.length) {
    const c = queue.shift();
    if (!c || c === ".") continue;
    if (c === "..") { cur = path.dirname(cur); continue; }
    const next = path.join(cur, c);
    try {
      if (lstatSync(next).isSymbolicLink()) {
        if (++hops > 40) return null;
        const t = readlinkSync(next);
        if (path.isAbsolute(t)) cur = path.parse(t).root;
        queue = t.split("/").concat(queue);
        continue;
      }
    } catch (e) { if (e.code !== "ENOENT" && e.code !== "ENOTDIR") return null; } // missing: the rest is taken as written
    cur = next;
  }
  return cur;
}
const real = (p) => { try { return realpathSync(p); } catch { return p; } };

/** Under `dir`, or `dir` itself. */
const inside = (p, dir) => p === dir || p.startsWith(dir + "/");
/** A linked worktree: `.git` is a FILE whose gitdir: points where `ok` accepts. A bare `.git` marker someone planted proves nothing. */
function isWorktree(dir, ok) {
  try {
    const f = path.join(dir, ".git");
    const g = lstatSync(f).isFile() && /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(f, "utf8"));
    return !!g && ok(real(path.resolve(dir, g[1])) + "/");
  } catch { return false; }
}
/** The root a path is relative to. In the project: the project, or a worktree .claude/worktrees/<name> registered in <project>/.git/worktrees/. */
function gitRoot(abs, cwd) {
  const project = real(process.env.CLAUDE_PROJECT_DIR || cwd);
  if (inside(abs, project)) {
    const w = /^\.claude\/worktrees\/[^/]+/.exec(path.relative(project, abs));
    return w && isWorktree(path.join(project, w[0]), (g) => g.startsWith(project + "/.git/worktrees/")) ? path.join(project, w[0]) : project;
  }
  for (let dir = path.dirname(abs); ; dir = path.dirname(dir)) { // elsewhere: a real .git directory or a valid linked worktree
    try { if (lstatSync(path.join(dir, ".git")).isDirectory() || isWorktree(dir, (g) => g.includes("/.git/worktrees/"))) return dir; } catch { /* no .git here */ }
    if (dir === path.dirname(dir)) return cwd;
  }
}
export function repoPath(file, cwd = process.cwd()) {
  const abs = path.resolve(cwd, file);
  return path.relative(gitRoot(abs, cwd), abs).split(path.sep).join("/");
}
/** Is this file in the live project checkout (not in a separate worktree)? */
function isLive(file, cwd) {
  const abs = real(path.resolve(cwd, file));
  return gitRoot(abs, real(cwd)) === real(process.env.CLAUDE_PROJECT_DIR || cwd);
}
/** Outside the project and not scratch space, or Claude Code's own user/managed settings: unattended sessions never write there. */
const PROTECTED = [...new Set([os.homedir(), "/root"])].map((h) => `${h}/.claude`).concat("/etc/claude-code");
function farOutside(p, cwd) {
  const roots = (x) => [x, real(x)];
  return PROTECTED.some((d) => inside(p, d)) || !roots(process.env.CLAUDE_PROJECT_DIR || cwd).concat(roots(os.tmpdir()), "/tmp").some((d) => inside(p, d));
}

// git, with options such as -C <dir> before the subcommand: /\bgit\s+(?:-\S+\s+(?:[^-\s]\S*\s+)?)*SUB/. As one regex it is quadratic (every "git" starts a scan to the end),
// so the prefix is walked once, each position is visited once, and SUB is tested (sticky) only where a prefix can end.
const subPositions = (s, ci) => {
  const n = s.length, seen = new Uint8Array(n + 1), out = [], todo = [];
  const ws = (c) => { const k = c.charCodeAt(0); return k === 32 || (k >= 9 && k <= 13) || (k >= 0xa0 && /\s/.test(c)); };
  const tokenEnd = (i) => { while (i < n && !ws(s[i])) i++; return i; };
  const skipWs = (i) => { const j = i; while (i < n && ws(s[i])) i++; return i > j ? i : -1; }; // \s+ : at least one
  for (const m of s.matchAll(ci ? /\bgit\s+/gi : /\bgit\s+/g)) todo.push(m.index + m[0].length);
  while (todo.length) {
    const q = todo.pop();
    if (q > n || seen[q]) continue;
    seen[q] = 1; out.push(q);
    if (s[q] !== "-") continue;
    const e = tokenEnd(q); // -\S+ needs a second character
    if (e - q < 2) continue;
    const q1 = skipWs(e);
    if (q1 < 0) continue;
    todo.push(q1);
    if (q1 < n && s[q1] !== "-") { const q2 = skipWs(tokenEnd(q1)); if (q2 >= 0) todo.push(q2); } // [^-\s]\S*\s+
  }
  return out;
};
const posCache = new Map();
const cachedPositions = (s, ci) => { const k = (ci ? "i" : "c") + s; let p = posCache.get(k); if (!p) { if (posCache.size > 12) posCache.clear(); p = subPositions(s, ci); posCache.set(k, p); } return p; };
const git = (re, flags = "") => {
  const sub = new RegExp(re.source, flags + "y"), ci = flags.includes("i");
  return { source: re.source, flags, test(s) { for (const p of cachedPositions(s, ci)) { sub.lastIndex = p; if (sub.test(s)) return true; } return false; } };
};
// The word vercel/vc anywhere (also after a path: node_modules/.bin/vercel), never vercel.json, *.vercel.app, .vercelignore. Position-free on purpose:
// wrappers and assignments (sudo, FOO=1, xargs ...) cannot hide it. False positives (echo vercel) are accepted.
const VC_WORD = String.raw`(?<![\w.-])(?:vercel|vc)(?![\w.:-])`;
const VC_FLAGS = String.raw`(?:--prod\b|--target[=\s]+production\b|\bpromote\b|\brollback\b|\balias\b|\benv\s+(?:pull|add|rm)\b)`;
// A token that starts with ... : after start, space, quote, / < = (
const TOKEN = String.raw`(?:^|[\s"'/<=({,])`;
// What may follow a dump command: end, a pipe or separator, a redirection, a comment.
const END = String.raw`(?=$|[|;&)}\n\x60<>#]|\d+[<>])`;
// A variable whose name says secret (PWD and OLDPWD exactly are not).
// Secret = any _-segment is a secret word (KEY_ID, X_AUTH_Y), or the whole name ends in one (ACCESSKEY, DBPASS, PGPASSWORD). So AUTHOR, KEYBOARD, TOKENIZER are fine; MONKEY is an accepted false positive.
const SECRET_VAR = String.raw`(?!(?:OLDPWD|PWD)(?!\w))(?:(?:\w*_)?(?:TOKEN|SECRET|KEY|PASS|PASSWORD|PASSPHRASE|PWD|CRED|CREDENTIALS|AUTH)(?:_\w*)?|\w*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PASSPHRASE|PASS|PWD|CRED|CREDENTIALS?|AUTH)(?:S|FILE|\d+)?|\w*DATABASE_URL(?:_\w*)?)(?!\w)`;
const SECRET_USE = String.raw`\$\{?${SECRET_VAR}`;
// Commands that print or send their arguments: a secret variable must not reach them (echo/printf are in the rule below).
const SINK = "cat|tac|tee|curl|wget|nc|ncat|netcat|socat|telnet|base64|xxd|hexdump|head|tail|less|strings|openssl";
// $@ $* $1 ${...} $(...) `...`, bounded so no input makes them slow.
const EXPANSION = /\$[@*\d]|\$\{[^{}]{0,200}\}|\$\(\([^()]{0,200}\)\)|\$\[[^\]]{0,200}\]|\$\([^()]{0,200}\)|`[^`]{0,200}`/g;
export const stripExpansions = (s) => { for (let i = 0; i < 5; i++) { const t = s.replace(EXPANSION, ""); if (t === s) break; s = t; } return s; };
const VC_RE = new RegExp(VC_WORD);
// Harmless only when it is the whole segment: vercel --version, -v, help, whoami.
const vcSafe = (cmd) => { const segs = cmd.split(/&&|\|\||[;|&\n]/).filter((s) => VC_RE.test(s)); return segs.length > 0 && segs.every((s) => /^\s*(?:vercel|vc)\s+(?:--version|-v|help|whoami)\s*$/.test(s)); };
const DB_RE = /\b(psql|pg_dump|pg_restore|pg_ctl|dropdb|createdb|dropuser|createuser|pg_dumpall|pg_basebackup|pg_upgrade|initdb|pg_resetwal)\b|postgres(ql)?:\/\/(?![^/@\s]*@?(127\.0\.0\.1|localhost)[:/])/;
// The local test PostgreSQL only: [runuser -u postgres --] [/usr/lib/postgresql/N/bin/]pg_ctl start|stop|status|restart, every token on an allowlist
// (data dir, log and socket dir under /tmp/tend-pgtest, hosts 127.0.0.1/localhost, port 54329), optionally `| tail -N`. Anything else is the database rule.
const TESTDIR = /^\/tmp\/tend-pgtest(?:\/(?!\.\.?(?:\/|$))[\w.-]+)*$/;
const TESTSUB = (p) => TESTDIR.test(p) && p !== "/tmp/tend-pgtest";
const pgOptions = (o) => { // the -o '...' string
  const t = o.trim().split(/\s+/).filter(Boolean);
  for (let i = 0; i < t.length; i++) {
    const m = /^-([phk])(.*)$/.exec(t[i]); if (!m) return false;
    const v = m[2] || t[++i] || "";
    if (m[1] === "p" ? v !== "54329" : m[1] === "h" ? !(["127.0.0.1", "localhost"].includes(v) || TESTDIR.test(v)) : !TESTDIR.test(v)) return false;
  }
  return true;
};
function pgLocal(cmd) {
  const m = /^\s*(?:runuser -u postgres -- )?(?:\/usr\/lib\/postgresql\/\d+\/bin\/)?pg_ctl((?:\s[^|]*)?)(?:\|\s*tail(?:\s+-\d+)?)?\s*$/.exec(cmd);
  if (!m || /[;&|`$<>\\(){}\n]|:\/\//.test(m[1])) return false;
  const t = m[1].match(/'[^']*'|"[^"]*"|\S+/g) ?? [], unq = (s) => s.replace(/^(['"])(.*)\1$/, "$2");
  let actions = 0, dataDir = false; // a bare pg_ctl falls back to $PGDATA: -D under the test dir is required
  for (let i = 0; i < t.length; i++) {
    const a = unq(t[i]);
    if (["start", "stop", "status", "restart"].includes(a)) actions++;
    else if (a === "-D") { if (!TESTSUB(unq(t[++i] ?? ""))) return false; dataDir = true; }
    else if (a === "-l") { if (!TESTSUB(unq(t[++i] ?? ""))) return false; }
    else if (a === "-o") { if (!pgOptions(unq(t[++i] ?? ""))) return false; }
    else if (a === "-m") { if (!["smart", "fast", "immediate"].includes(unq(t[++i] ?? ""))) return false; }
    else if (a === "-t") { if (!/^\d+$/.test(unq(t[++i] ?? ""))) return false; }
    else if (!["-w", "-W", "-s"].includes(a)) return false;
  }
  return actions === 1 && dataDir;
}
const BASH_DENY = [
  [git(/push\b[^|;&]*\s(\+?(refs\/heads\/)?(main|master)\b|\S*:(refs\/heads\/)?(main|master)\b)/), "pushing to main is never done by an agent: open a pull request"],
  [git(/push\b[^|;&]*\s(--force\b|--force-with-lease\b|-[a-z]*[fd][a-z]*(?=\s|$)|--mirror\b|--delete\b|--all\b|:[^\s:]|\+\S)/), "force push, mirror, --all and remote deletes are not allowed"],
  [new RegExp(String.raw`${VC_WORD}[^|;&]*${VC_FLAGS}|${VC_FLAGS}[^|;&]*${VC_WORD}`), "production deploys and Vercel environment changes need the owner"],
  [new RegExp(String.raw`${TOKEN}(\.env(?!\w)(?!\.(example|sample|template)(?![\w-]))|\.(?:\{|\[[^\]\s"']*\](?:nv|etrc|ercel|gpass|ws[\/\s"']|sh[\/\s"']|redentials|it-cred|ocker|pmrc|onfig\/gh|ube|nupg|[^\s"']?[*?\[{])|e[^\s"']{0,2}[*?\[{])|id_(?:rsa|ed25519|ecdsa|dsa|[^\s"'/]{0,3}[*?\[{])|\.vercel(?![\w.-])|\.(?:credentials\.json|netrc|pgpass|npmrc|git-credentials)(?![\w-])|\.config\/gh\/hosts\.yml|\.docker\/config\.json|\.aws\/credentials|\.(?:ssh|gnupg|kube)(?![\w-])|\.n[?*]trc|\.git-cred[\w.-]*[*?]|\.aws\/cred[\w.-]*[*?]|\.config\/gh\/h[\w.-]*[*?]|i[?*]_rsa|\.cred[\w.-]*[*?])|\.pem(?![\w-])`), "secret files (.env*, .vercel/, *.pem, ssh keys) are not read from the shell"],
  [/\bgh\s+auth\s+(token\b|status\b[^|;&]*\s-[a-z]*t[a-z]*(?=\s|$))|--show-token\b/, "this prints a credential"],
  [new RegExp(String.raw`(?<![\w.:-])(?:print` + String.raw`env|env)(?:\s+(?:--(?:unset|chdir|split-string)\s+\S+|-[0-9a-zA-Z]*[uCS]\s+\S+|-\S*))*\s*${END}|\bexport\s+-p\b|\b(declare|typeset)\s+-[a-z]*[xp]|(?<![\w.:-])(set|export)\s*${END}|\bcompgen\s+-[a-z]*v|\/proc\/[^\s]*\/environ|\b(node|nodejs|bun|deno)\b[^|;&]*\s-[a-z]*[ep]\b[^|&]*process\.env(?![\w.\[])|\bpython3?\b[^|;&]*\s-c\b[^|&]*os\.environ(?!\[|\.get\b)`), "dumping the environment can print secrets"],
  [new RegExp(String.raw`(?<![\w.:-])print` + String.raw`env\s+(?:-\S+\s+)*${SECRET_VAR}|\b(?:echo|printf)\b[^|;&\n]*\$\{?${SECRET_VAR}`, "i"), "reading a secret variable"],
  [new RegExp(String.raw`<<<[^|;&\n]*${SECRET_USE}|(?<![\w.:-])(?:${SINK})(?![\w.-])[^|;&\n]*${SECRET_USE}|\$\{![A-Za-z_]\w*[*@]?\}`, "i"), "a secret variable must not be passed to a command, a here-string or read indirectly"],
  [git(/credential(?:-[\w-]+)?(?![\w-])/), "git credential helpers print stored credentials"],
  [/(?<![\w.-])git-credential(?![\w])|\bgh\s+auth\s+git-credential\b/, "credential helpers print stored credentials"],
  [git(/config\b[^|;&\n]*--get[\w-]*[^|;&\n]*credential/i), "reading git credential configuration"],
  [git(/config\b(?=[^|;&\n]*(?:--list|\s-l)(?![\w-]))(?=[^|;&\n]*--show-origin)(?:[^|;&\n]*(?:credential|token|url)|[^;&\n|]*\|(?!\|))/i), "the git configuration list can hold credentials in urls"],
  [/\b(?:cat|less|more|head|tail|bat|nl|tac|strings|base64|xxd|od|grep|rg|awk|sed)\b[^|;&\n]*(?:~|\$HOME|\$\{HOME\}|\/root|\/home\/[^\s\/]+)\/\.gitconfig/, "the global git configuration can hold credentials"],
];
const BASH_ASK = [
  [git(/(merge|rebase|cherry-pick)\b/), "merging or rewriting history: confirm the target is not main"],
  [git(/(reset\s+--hard|clean\b[^|;&]*\s-[a-z]*f|branch\s+-D|worktree\s+remove\s+--force|checkout\s+(--\s|\.(\s|$))|restore\b(?![^|;&]*(--staged|\s-S\b)))/), "destructive git command", true],
  [/\brm(?=\s)(?=[^|;&\n]*\s(-[a-z]*r[a-z]*|--recursive)(?=\s|$))|\bfind\b[^|;&]*\s-delete\b|\bshred\b|\btruncate\s+-s/i, "destructive file command", (c) => !safeRm(c)],
  [/\b(drop\s+(table|database|schema|role|owned)|truncate\s+table|delete\s+from|alter\s+role|grant\s|revoke\s)/i, "database write or permission change", true],
  [DB_RE, "database command: confirm it targets a local test server, never production", true],
  [/\bgh\s+(pr\s+merge|api\b[^|;&]*((-X|--method)[\s=]*(PUT|POST|PATCH|DELETE)|\s(-f|-F|--field|--raw-field|--input)\b))|\bgh\s+(release|secret|variable|workflow\s+run|repo\s+(delete|edit))/i, "GitHub write: merges, settings and releases need the owner", true],
  [VC_RE, "Vercel CLI: deployments need the owner", true],
  [/\bgit\s[^|;&]*\s--no-verify\b/, "skipping hooks is not allowed", true], // linear; the earlier form with the option prefix was cubic
  [git(/commit\b[^|;&]*\s-[a-z]*n[a-z]*(?=[\s|;&)}<>#\x60]|$)/), "skipping hooks is not allowed", true, true], // -n: tested on `flagsOnly`
  [/\bgit\b[^|;&]*\s(-c\s*|--config-env[=\s])(core\.(hooksPath|fsmonitor|sshCommand)|alias\.[^\s=]*=!)|\bgit\b[^|;&]*\s--config-env[=\s]alias\.|\bGIT_CONFIG_(PARAMETERS|COUNT|KEY_\w*|VALUE_\w*)=/i, "git config on the command line can run arbitrary commands", true],
  [/\bnpm\s+(install|i|add|uninstall|remove|update)\b(?!\s*$)|\bnpm\s+publish\b/, "dependency change: package.json is security-sensitive"],
];
const MESSAGE_ARG = /(\s(?:-[a-zA-Z]*[mF]|--message|--file)(?:=|\s*))("[^"]*"|'[^']*'|\S+)/g;
/** Every regex a Bash command meets, for the timing test (scripts/ci/agent-guard.test.mjs). */
export const BASH_REGEXES = [...BASH_DENY, ...BASH_ASK].map(([re]) => re).concat(CONFIG_MENTION, WRITE_VERB, EXPANSION, MESSAGE_ARG);
/** Read-only MCP tool names; any other mcp__<server>__<tool> is a write (deploy, send, create, update, delete ...). */
const MCP_READ = /^((get|list|search|read|fetch|query|view|count|aggregate|describe|check|resolve|peek|help|whats_new)([_-]|$)|.*[_-](list|get|read)$|web_fetch_)/;
/** A write verb as a whole word anywhere in the name wins, even after a read prefix (get_and_delete). */
const MCP_WRITE = /^run[_-]|(^|[_-])(delete|create|update|merge|send|deploy|purge|drop|pop|reset|mark|set|add|remove|cancel|promote|rollback|write|push|trigger|rerun|publish|upload|archive|edit|trash|schedule|save|move|rename|share|insert|patch|modify|apply|exec|execute|import|approve|invite|submit|restore|upsert|replace|clear|start|stop)([_-]|$)|(^|[_-])(?<!^(get|read|view)[_-])post([_-]|$)/;
/** After a read prefix (get_ ...) these words are nouns (get_run_logs, list_post_x); any other write verb or _and_ still makes it a write. */
const MCP_NOUN = new Set(["import", "start", "edit", "post", "run", "stop", "schedule", "archive", "share"]);
function mcpWrite(n) {
  const m = /^(?:get|list|read|view|search|describe)[_-](.+)$/.exec(n);
  if (!m) return MCP_WRITE.test(n);
  return /(^|[_-])(and|or|then)([_-]|$)/.test(m[1]) || MCP_WRITE.test(m[1].split(/[_-]/).filter((x) => !MCP_NOUN.has(x)).join("_"));
}
/** Secrets named in a Grep/Glob path or glob. */
/** Directories that hold credentials: no Grep/Glob under them (the project's own .claude is fine, ~/.claude is not). */
const SECRET_DIR = /(^|\/)(\.(aws|docker|ssh|vercel|gnupg|kube)|\.config\/gh)(\/|$)/;
const SECRET_GLOB = /(^|\/)(\.env(?!\.(example|sample|template)$)|\.(?:[*?\[{]|e[^\s/]{0,2}[*?\[{])|\.vercel(\/|$)|[^/]*\.pem|id_[a-z0-9*]+|\.credentials\.json|\.config\/gh\/hosts\.yml|\.git-credentials|\.netrc|\.pgpass|\.npmrc|\.docker\/config\.json|\.aws\/credentials)|[{,]env[,}]|\*\.env|\{[^}]*\.env/i;

/** The decision for one PreToolUse input: { decision: "deny" | "ask" | "allow", why }. */
export function decide(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) || typeof input.tool_name !== "string" || !input.tool_name) return deny("guard could not read this call");
  const tool = input?.tool_name ?? "", ti = input?.tool_input ?? {}, cwd = input?.cwd ?? process.cwd();
  // Before any regex runs: a string too long to check in time is never let through (see MAX_COMMAND).
  // A Grep pattern is never matched by the guard, so it has no cap (by key: a path equal to the pattern is still capped).
  const limits = [["tool name", tool, MAX_NAME], ["cwd", cwd, MAX_PATH], ["command", ti.command, MAX_COMMAND], ["path", ti.file_path, MAX_PATH], ["path", ti.notebook_path, MAX_PATH], ["path", ti.path, MAX_PATH], ["glob", ti.glob, MAX_PATH]];
  if (tool !== "Grep") limits.push(["pattern", ti.pattern, MAX_PATH]);
  const long = limits.find(([, s, max]) => (typeof s === "string" || s?.length !== undefined) && String(s).length > max);
  if (long) return attended(input) ? ask(`${long[0]} too long to check`) : deny(NEEDS_OWNER + `${long[0]} too long to check`);
  if (["Edit", "Write", "MultiEdit", "NotebookEdit", "Read"].includes(tool)) {
    const file = ti.file_path ?? ti.notebook_path ?? "";
    if (!file) return ask("no file path in the tool call");
    // Judge the path as given and as resolved through symlinks; the stricter answer wins.
    const abs = path.resolve(cwd, file), seen = [], resolved = realAbs(path.isAbsolute(file) ? file : `${cwd}/${file}`); // not collapsed first: link/../x
    for (const p of new Set(resolved ? [abs, resolved] : [abs])) {
      const rel = repoPath(p, cwd);
      if (SECRET_FILE.test(rel)) return deny(`${rel} may hold secrets`);
      if (tool === "Read") continue;
      if (CONFIG.test(rel) && !attended(input) && isLive(p, cwd)) return deny(NEEDS_OWNER + `${rel} is guard/agent configuration`);
      if (!attended(input) && !inside(p, real(process.env.CLAUDE_PROJECT_DIR || cwd)) && farOutside(p, cwd)) return deny(NEEDS_OWNER + `${p} is outside the project and scratch space, or user/managed settings`);
      if (rel.startsWith("../") && !inside(p, real(os.tmpdir())) && !inside(p, "/tmp")) seen.push(ask(`${rel} is outside this repository`));
      else if (SENSITIVE.some((re) => re.test(rel))) seen.push(ask(`${rel} is security-sensitive (CLAUDE.md): the owner approves this edit`));
    }
    if (!resolved && tool !== "Read") return attended(input) ? ask("this path cannot be resolved (symlink loop or unreadable)") : deny(NEEDS_OWNER + "this path cannot be resolved");
    if (seen.length) return seen[0];
    return { decision: "allow" };
  }
  if (tool === "Bash") {
    const cmd = String(ti.command ?? ""), norm = cmd.replace(/\$(?=["'])|["'\\]/g, ""); // quotes and backslashes must not hide a word: git push origin "main"
    // For the commit -n check only: the text of -m/--message/-F is blanked unless it holds a command substitution; the rest is checked with quotes stripped.
    const flagsOnly = cmd.replace(MESSAGE_ARG,(m, flag, arg) => (/\$\(|`/.test(arg) ? m : `${flag}""`)).replace(/["'\\]/g, "");
    const bare = stripExpansions(norm); // an empty expansion splits a word (v$@ercel): the rules also see the command without expansions
    const views = [...new Set([cmd, norm, bare])]; // equal copies are tested once
    const hit = (re) => views.some((v) => re.test(v));
    for (const [re, why] of BASH_DENY) if (hit(re)) return deny(why);
    let first;
    for (const [re, why, crit, unq] of BASH_ASK) if ((re === VC_RE && vcSafe(cmd) && vcSafe(norm) && vcSafe(bare)) || (re === DB_RE && pgLocal(cmd))) continue; else if (unq ? re.test(flagsOnly) : hit(re)) {
      if (!attended(input) && (typeof crit === "function" ? crit(cmd) : crit)) return deny(NEEDS_OWNER + why);
      first ??= ask(why);
    }
    if (hit(CONFIG_MENTION) && hit(WRITE_VERB)) return attended(input) ? first ?? ask("writes guard/agent configuration") : deny(NEEDS_OWNER + "writes guard/agent configuration");
    return first ?? { decision: "allow" };
  }
  if (tool === "Grep" || tool === "Glob") {
    const named = [ti.path, ti.glob, tool === "Glob" && ti.pattern].filter((x) => typeof x === "string");
    // An absolute Glob pattern names a directory too: its part before the first wildcard.
    const patDir = tool === "Glob" && typeof ti.pattern === "string" && /^(\/|~|\$\{?HOME\}?)/.test(ti.pattern) ? ti.pattern.slice(0, ti.pattern.search(/[*?[{]|$/)).replace(/\/[^/]*$/, "") || "/" : null;
    const dirs = [ti.path, patDir].filter((x) => typeof x === "string").flatMap((d) => [d, path.resolve(cwd, d), realAbs(path.resolve(cwd, d)) ?? ""]);
    const homes = [...new Set([os.homedir(), "/root"])], home = homes.map((h) => `${h}/.claude`);
    const bareHome = dirs.some((d) => d && (/^(~|\$HOME|\$\{HOME\})\/?$/.test(d) || homes.some((h) => h === d || h.startsWith(d.replace(/\/$/, "") + "/")))); // the home directory or an ancestor
    if (bareHome && !named.some((x) => SECRET_GLOB.test(x) || SECRET_DIR.test(x))) return attended(input) ? ask("searching the home directory reaches credentials") : deny(NEEDS_OWNER + "searching the home directory reaches credentials");
    if (named.some((x) => SECRET_GLOB.test(x) || SECRET_DIR.test(x)) || dirs.some((d) => SECRET_DIR.test(d) || home.some((h) => inside(d, h)) || /^(~|\$HOME|\$\{HOME\})\/\.claude(\/|$)/.test(d))) return deny("searching for secret files is not allowed");
    return { decision: "allow" };
  }
  const mcp = /^mcp__.+?__(.*)$/.exec(tool);
  if (mcp && (mcpWrite(mcp[1]) || !MCP_READ.test(mcp[1]))) return attended(input) ? ask(`${tool} may change something outside this repository: the owner approves`) : deny(NEEDS_OWNER + `${tool} is not a read-only tool`);
  return { decision: "allow" };
}

// Run as the hook (not imported). Compared as real paths: a symlink, a space or a %-encoded path must not turn the hook into a silent no-op.
let isMain = false;
try { isMain = isMainThread && fileURLToPath(import.meta.url) === realpathSync(process.argv[1]); } catch { /* imported, no script path */ }
if (!isMainThread && workerData?.tendGuard) { // the watchdog's worker: decide, answer, done
  const mod = workerData.decideModule ? await import(workerData.decideModule) : { decide };
  parentPort.postMessage(mod.decide(workerData.input));
}
/**
 * The hook body: parse stdin, run decide() in a worker, deny if it has not answered in time. Claude Code lets a call through when a hook times out,
 * and `timeout` does not exist everywhere (macOS), so the guard bounds itself. `decideModule` and `watchdogMs` exist for the tests only: the CLI below
 * passes neither, and nothing from stdin, env or argv reaches them.
 */
export async function runCli(stdinText, { decideModule, watchdogMs = 6000 } = {}) {
  let out, exitCode = 0;
  try {
    const input = JSON.parse(stdinText);
    const r = await new Promise((resolve) => {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { tendGuard: true, input, decideModule } });
      const timer = setTimeout(() => { w.terminate(); resolve({ ...deny(`the guard did not finish within ${watchdogMs / 1000} s (a command built to be slow to check?): denying instead of letting it through`), timedOut: true }); }, watchdogMs);
      w.once("message", (m) => { clearTimeout(timer); resolve(m); });
      w.once("error", (e) => { clearTimeout(timer); resolve(deny(`guard worker failed (${String(e?.message).slice(0, 80)})`)); });
      w.once("exit", () => { clearTimeout(timer); resolve(deny("guard worker ended without an answer")); });
    });
    if (!["allow", "ask", "deny"].includes(r?.decision)) throw new Error("the decide module returned no valid decision");
    out = r.decision === "allow" ? undefined : r;
    if (r.timedOut) exitCode = 2;
  } catch (e) {
    out = deny(`guard could not check this call (${e.message.slice(0, 80)}): the mode is unknown, so denying instead of allowing`);
  }
  const stdout = out ? JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: out.decision, permissionDecisionReason: `TEND guard: ${out.why}` } }) : "";
  return { stdout, stderr: exitCode ? `TEND guard: ${out.why}\n` : "", exitCode };
}
if (isMain) {
  let text = "";
  try { text = readFileSync(0, "utf8"); } catch { /* unreadable stdin: runCli denies on the empty text */ }
  const { stdout, stderr, exitCode } = await runCli(text);
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  process.exit(exitCode);
}
