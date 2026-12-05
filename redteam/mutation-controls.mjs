#!/usr/bin/env node
// Negative controls: a security test is only evidence if it FAILS when the check it claims to protect is removed. Each mutation below deletes or
// weakens one real check in the source, runs the tests that should notice, and requires them to fail. A mutation that the tests do NOT notice
// is reported as UNDETECTED and fails the run. Every mutation, build and server runs in a throwaway copy of the tree, never in the real one:
// a run stopped at any point (SIGKILL included) cannot leave a weakened check, or a mutated build in .next, behind.
//   node redteam/mutation-controls.mjs            unit-level mutations (fast, embedded database; with TEND_TEST_DATABASE_URL also the PostgreSQL ones)
//   node redteam/mutation-controls.mjs --routes   route mutations: production build + tenant matrix (about 1 minute each)
//   node redteam/mutation-controls.mjs --ui       UI mutations: production build + xss-ui on the real pages (needs Chromium and playwright)
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const real = path.resolve(import.meta.dirname, "..");
// The copy: fresh files for everything git tracks or would add (so a write there never reaches a real file, as a hardlink would), and
// node_modules as hardlinks (it is only read). Removed on exit and on SIGINT/SIGTERM; after a SIGKILL it is left in the temp directory.
const root = mkdtempSync(path.join(tmpdir(), "tend-mutation-"));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
// Children run asynchronously (spawnSync would hold every signal until the build or the sweep ends), each in its own process group, so a
// signal stops the whole tree of them before the copy is removed.
const children = new Set();
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { for (const c of children) try { process.kill(-c.pid, "SIGKILL"); } catch {} process.exit(1); });
const sh = (cmd, args, { timeout, env } = {}) => new Promise((resolve) => {
  const c = spawn(cmd, args, { cwd: root, env: env ?? process.env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  children.add(c);
  let stdout = "";
  c.stdout.on("data", (d) => (stdout += d)); c.stderr.resume(); // both drained: a full pipe would block the child
  const kill = setTimeout(() => { try { process.kill(-c.pid, "SIGKILL"); } catch {} }, timeout);
  c.on("close", (status) => { clearTimeout(kill); children.delete(c); resolve({ status, stdout }); });
});
for (const f of execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: real, encoding: "utf8" }).split("\0").filter(Boolean)) {
  if (!existsSync(path.join(real, f))) continue; // deleted in the working tree
  mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
  copyFileSync(path.join(real, f), path.join(root, f));
}
if (existsSync(path.join(real, "node_modules"))) execFileSync("cp", ["-al", realpathSync(path.join(real, "node_modules")), path.join(root, "node_modules")]);
// TAP always: newer Node versions print the spec format even when not on a terminal, and a mutation only counts as detected by failing TESTS.
const T = (...f) => ["--no-warnings", "--test", "--test-reporter=tap", ...f];
const U = "src/server/enforcement-verify.test.ts", P = "src/server/policy.test.ts";
const unit = [
  { id: "M-01", why: "numeric rule: a wrong-typed value is 'no match' again", file: "src/server/policy.ts", find: '  if (wrongType) return "unknown";', to: "", tests: [U, P] },
  { id: "M-02", why: "a list whose elements disagree is judged by 'every element' again", file: "src/server/policy.ts", find: "  if (values.length > 1) {", to: "  if (false as boolean) {", tests: [U] },
  { id: "M-03", why: "hidden characters in a string are compared as plain text again", file: "src/server/policy.ts", find: "  if (comparesText && values.some((v) => typeof v === \"string\" && INVISIBLE_ARG.test(v))) return \"unknown\";", to: "", tests: [U] },
  { id: "M-04", why: "traversal paths are 'not under' instead of unknown", file: "src/server/policy.ts", find: "  if (c.pathUnder && values.some((v) => typeof v === \"string\" && (!v.startsWith(\"/\")", to: "  if (false as boolean && values.some((v) => typeof v === \"string\" && (!v.startsWith(\"/\")", tests: [U] },
  { id: "M-05", why: "a missing argument is 'no match' for deny/approve rules", file: "src/server/policy.ts", find: '  if (value === undefined) return onlyExists ? c.exists === false : "unknown";', to: "  if (value === undefined) return onlyExists ? c.exists === false : false;", tests: [U, P] },
  { id: "M-06", why: "two spellings of an argument name are no longer ambiguous", file: "src/server/policy.ts", find: "    if (Object.keys(o).some((own) => own !== k && foldKey(own) === want)) return UNKNOWN;", to: "", tests: [U] },
  { id: "M-07", why: "an approval nobody used in time can still be spent (both the sweep and the spend check on its expiry removed; either alone is covered by the other)", file: "src/server/authz.ts", edits: [
    { find: "WHERE id = ? AND agent_id = ? AND status = 'approved' AND approved_until > ? AND fingerprint = ?\", now, id, agent.id, now, fp)", to: "WHERE id = ? AND agent_id = ? AND status = 'approved' AND fingerprint = ?\", now, id, agent.id, fp)" },
    { find: "OR (status = 'approved' AND approved_until <= ?) RETURNING id, agent_id\", now, now);", to: "OR (status = 'approved' AND FALSE AND approved_until <= ?) RETURNING id, agent_id\", now, now);" }], tests: [U] },
  { id: "M-08", why: "spend no longer compares the request with what was approved", file: "src/server/authz.ts", find: "WHERE id = ? AND agent_id = ? AND status = 'approved' AND approved_until > ? AND fingerprint = ?\", now, id, agent.id, now, fp)", to: "WHERE id = ? AND agent_id = ? AND status = 'approved' AND approved_until > ?\", now, id, agent.id, now)", tests: [U] },
  { id: "M-09", why: "a revoked or expired key no longer stops an approval already in flight", file: "src/server/authz.ts", find: '  if (keyRevoked(a, agent)) return { effect: "deny" as const, reason: "key_revoked" };', to: "", tests: [U] },
  { id: "M-10", why: "the agent cap per workspace is removed", file: "src/server/repo.ts", find: "if (workspace !== DEFAULT_WORKSPACE && (await q.get", to: "if (false as boolean && (await q.get", tests: [U] },
  { id: "M-11", why: "the event feed reads every workspace's rows again", file: "src/server/sync.ts", find: "await eventsAfter(db, seq, 500, [...ids])", to: "await eventsAfter(db, seq, 500)", tests: [U] },
  { id: "M-12", why: "an expired key still authenticates", file: "src/server/repo.ts", find: "  if (!r || keyExpired(r)) return undefined;", to: "  if (!r) return undefined;", tests: [U] },
  { id: "M-13", why: "a decided review can be decided again (the status check and the SQL guard in decide both removed; either alone is covered by the other)", file: "src/server/repo.ts", edits: [
    { find: "if (r.status !== \"pending\") throw new HttpError(409, \"already_decided\"", to: "if (false as boolean) throw new HttpError(409, \"already_decided\"" },
    { find: "WHERE id = ? AND status = 'pending' AND expires_at > ?\",\n        status, ms(now)", to: "WHERE id = ? AND expires_at > ?\",\n        status, ms(now)" }], tests: [U] },
  { id: "M-14", why: "agent-written free text keeps invisible characters", file: "src/lib/clean.ts", find: "[0x00, 0x08], [0x0b, 0x0c], [0x0e, 0x1f], [0x7f, 0x9f], [0xad, 0xad], [0x34f, 0x34f], [0x61c, 0x61c], [0x115f, 0x1160], [0x180e, 0x180e],\n  [0x200b, 0x200b], [0x200e, 0x200f]", to: "[0x00, 0x08], [0x0b, 0x0c], [0x0e, 0x1f], [0x7f, 0x9f], [0x200e, 0x200f]", tests: ["src/server/hardening.test.ts"] },
  { id: "M-15", why: "the production default becomes public again", file: "src/server/config.ts", find: '    return process.env.NODE_ENV === "production" ? false : !this.adminToken;', to: "    return !this.adminToken;", tests: ["src/server/config-hardening.test.ts"] },
  { id: "M-19", why: "workspace roles are not enforced (every member may do everything)", file: "src/server/rbac.ts", find: "  if (!atLeast(role, NEEDS[need])) throw", to: "  if (false as boolean) throw", tests: ["src/server/rbac.test.ts"] },
  { id: "M-20", why: "member changes trust the role the session lookup saw, not the role at the time of the change", file: "src/server/members.ts", find: "  const me = members.find((m) => m.id === s.userId && m.disabled_at === null);", to: "  const me = { role: s.role, disabled_at: null };", tests: ["src/server/rbac.test.ts"] },
  { id: "M-21", why: "a TOTP code can be used again (replay protection removed)", file: "src/server/mfa.ts", edits: [
    { find: ", ...(r.last_step !== null && { afterTimeStep: Number(r.last_step) })", to: "" },
    { find: "WHERE user_id = ? AND (last_step IS NULL OR last_step < ?)\", res.timeStep, r.user_id, res.timeStep)", to: "WHERE user_id = ?\", res.timeStep, r.user_id)" }], tests: ["src/server/mfa.test.ts"] },
  { id: "M-22", why: "sign-in no longer asks for the second factor", file: "src/server/accounts.ts", find: "  if (factor === \"missing\") throw", to: "  if (false as boolean) throw", tests: ["src/server/mfa.test.ts"] },
  // SF-02, SF-06: the MCP proxy passes on only one parsed object, re-serialised, and refuses values the approval cannot show exactly.
  ...[
    ["M-24", "MCP proxy: a line it cannot parse reaches the server unchecked", 'catch { return send(output, rpcError(null, "not valid JSON", -32700)); }', "catch { return server.stdin.write(`${line}\\n`); }"],
    ["M-25", "MCP proxy: a JSON-RPC batch reaches the server unchecked", "    if (Array.isArray(msg)) {", "    if (Array.isArray(msg)) return server.stdin.write(`${line}\\n`);\n    if (false) {"],
    ["M-26", "MCP proxy: a tools/call without an id reaches the server unchecked", '    if (id === null) return send(output, rpcError(null, "a tools/call needs an id (a string or a whole number)"));', "    if (id === null) return server.stdin.write(`${line}\\n`);"],
    ["M-27", "MCP proxy: an approved call is forwarded as the host's raw bytes, not what TEND checked", "      send(server.stdin, call); // exactly what TEND was asked about, once", "      server.stdin.write(`${line}\\n`);"],
    ["M-28", "MCP proxy: arguments with the same key twice are approved", ": duplicateKeys(line) ?", ": false ?"],
    ["M-29", "MCP proxy: unsafe integers and infinite numbers are approved", ": inexact(msg.params) ?", ": false ?"],
  ].map(([id, why, find, to]) => ({ id, why, file: "examples/mcp-proxy/tend-mcp-proxy.mjs", find, to, tests: ["src/server/mcp-proxy.test.ts"] })),
  { id: "M-30", why: "hooks: a command in which a secret-shaped part was redacted goes to TEND with the target shown as *** (SF-08)", file: "examples/hooks/tend-hooks.mjs", find: "shell ? redact(raw) !== raw || UNSHOWN.test(raw)", to: "shell ? UNSHOWN.test(raw)", tests: ["examples/hooks/tend-hooks.test.mjs"] },
  // SF-07: the shipped SDK files (what the behavioural tests load); the static check on examples/ is covered by the same test file.
  // Security review of the fixes above: the hooks fail closed on any redacted assignment, the proxy binds the whole tools/call and cannot crash.
  { id: "M-33", why: "hooks: a path, URL or tool name that is shown differently (*** or a space) goes to TEND anyway", file: "examples/hooks/tend-hooks.mjs", find: ": v !== raw) hidden = true;", to: ": false) hidden = true;", tests: ["examples/hooks/tend-hooks.test.mjs"] },
  { id: "M-42", why: "hooks: the pre-tool hook asks TEND about a request whose target was hidden instead of refusing it", file: "examples/hooks/tend-hooks.mjs", find: "    if (hidden) {", to: "    if (false) {", tests: ["examples/hooks/tend-hooks.test.mjs"] },
  // Round-3 review: what TEND is shown must be what runs (invisible characters, tool names, Glob patterns).
  { id: "M-44", why: "hooks: a command with an invisible or control character (shown as a space) is not refused", file: "examples/hooks/tend-hooks.mjs", find: "redact(raw) !== raw || UNSHOWN.test(raw)", to: "redact(raw) !== raw", tests: ["examples/hooks/tend-hooks.test.mjs"] },
  { id: "M-45", why: "hooks: a path or URL is refused only when redacted, not when flattened (https://ev<soft hyphen>il.example)", file: "examples/hooks/tend-hooks.mjs", find: ": v !== raw) hidden = true;", to: ": redact(raw) !== raw) hidden = true;", tests: ["examples/hooks/tend-hooks.test.mjs"] },
  { id: "M-46", why: "hooks: the tool name skips the check (mcp__srv__token=abc goes to TEND as ***)", file: "examples/hooks/tend-hooks.mjs", find: "  const name = whole(tool, 120);", to: "  const name = oneLine(tool, 120);", tests: ["examples/hooks/tend-hooks.test.mjs"] },
  { id: "M-47", why: "hooks: a Glob pattern that leaves the searched folder (../../.ssh/*) is not refused", file: "examples/hooks/tend-hooks.mjs", find: "if (tool === \"Glob\" && typeof i.pattern === \"string\"", to: "if (false && typeof i.pattern === \"string\"", tests: ["examples/hooks/tend-hooks.test.mjs"] },
  { id: "M-52", why: "hooks: a Glob brace, bracket or extglob group holding . / \\ or ~ ({..,a}/x, .[.]/x, {/,}etc/x) is not refused", file: "examples/hooks/tend-hooks.mjs", find: "|\\{[^{}]*[./\\\\~][^{}]*\\}|\\[[^\\]]*[./\\\\~][^\\]]*\\]|\\([^()]*[./\\\\~][^()]*\\)/.test(i.pattern)", to: "/.test(i.pattern)", tests: ["examples/hooks/tend-hooks.test.mjs"] },
  { id: "M-53", why: "hooks: a command with a Unicode space (U+00A0, U+2000-U+200A, U+3000), shown as an ordinary space, is not refused", file: "examples/hooks/tend-hooks.mjs", find: "(?:${INVISIBLE.source}|\\\\s)", to: "(?:${INVISIBLE.source})", tests: ["examples/hooks/tend-hooks.test.mjs"] },
  ...[
    ["M-34", "MCP proxy: params other than name, arguments and _meta are passed on without being checked", "unsafe = extra.length ? `parameters TEND does not check: ${extra.join(\", \").slice(0, 80)}` :", "unsafe ="],
    ["M-35", "MCP proxy: the host's own params (all of _meta, invented keys) are forwarded instead of the rebuilt call", "      send(server.stdin, call); // exactly what TEND was asked about, once", "      send(server.stdin, msg);"],
    ["M-36", "MCP proxy: a tools/call id that is not a safe integer (1e400, 1.5) is accepted", "Number.isSafeInteger(msg.id) ? msg.id : null;", "typeof msg.id === \"number\" ? msg.id : null;"],
    ["M-37", "MCP proxy: a tools/call look-alike (Tools/call, trailing space, tools.call) reaches the server ungated", '      if (typeof msg.method === "string" && msg.method.replace(/[^A-Za-z]/g, "").toLowerCase() === "toolscall") return', "      if (false) return"],
    ["M-48", "MCP proxy: a method that is not a string (5, an array) is forwarded", '    if (msg.method !== undefined && typeof msg.method !== "string") return', "    if (false) return"],
    ["M-49", "MCP proxy: the look-alike check is back to trim and lower-case (tools/call/, tools//call, tools.call pass)", 'msg.method.replace(/[^A-Za-z]/g, "").toLowerCase() === "toolscall"', 'msg.method.trim().toLowerCase() === "tools/call"'],
    ["M-50", "MCP proxy: a top-level key JSON-RPC does not define (Method, METHOD, __proto__) is passed on to the server", "    if (odd.length) return", "    if (false) return"],
    ["M-51", "MCP proxy: a message with neither a method nor a result or error is passed on", '    if (!Object.hasOwn(msg, "method") && Object.hasOwn(msg, "result") === Object.hasOwn(msg, "error")) return', "    if (false) return"],
    ["M-43", "MCP proxy: a method with a character outside printable ASCII (tools/call plus a zero-width space or NUL) is forwarded ungated", '.test(msg.method)) return send(output, rpcError(id, "a method name must be printable ASCII"));', '.test(msg.method) && false) return send(output, rpcError(id, "a method name must be printable ASCII"));'],
    ["M-41", "MCP proxy: an unsafe numeric id on a message other than tools/call is rounded and forwarded", '    if (typeof msg.id === "number" && id === null) return', "    if (false) return"],
    ["M-38", "MCP proxy: a message too deep to re-serialise crashes the proxy", '      try { return send(server.stdin, msg); } catch { return send(output, rpcError(id, "a message nested too deeply to pass on")); }', "      return send(server.stdin, msg);"],
  ].map(([id, why, find, to]) => ({ id, why, file: "examples/mcp-proxy/tend-mcp-proxy.mjs", find, to, tests: ["src/server/mcp-proxy.test.ts"] })),
  { id: "M-39", why: "OpenAI-compatible adapter: a 307/308 re-sends the provider key and the conversation", file: "examples/adapters/openai-compatible.mjs", find: '        redirect: "error", // a 307/308', to: "        // a 307/308", tests: ["examples/adapters/sdk.test.mjs"] },
  { id: "M-40", why: "claude-agent e2e: the admin token is re-sent on a redirect", file: "examples/claude-agent/e2e.mjs", find: "JSON.stringify({ token: TEND_ADMIN_TOKEN }), redirect: \"error\" });", to: "JSON.stringify({ token: TEND_ADMIN_TOKEN }) });", tests: ["examples/adapters/sdk.test.mjs"] },
  { id: "M-31", why: "JS SDK: the agent key follows a redirect", file: "public/sdk/tend.mjs", find: '        redirect: "error", // the key goes only to TEND_URL', to: "        // the key goes only to TEND_URL", tests: ["examples/adapters/sdk.test.mjs"] },
  { id: "M-32", why: "Python SDK: the agent key follows a redirect", file: "public/sdk/tend_gate.py", find: "            with _open(req, timeout=10) as res:", to: "            with urllib.request.urlopen(req, timeout=10) as res:", tests: ["examples/adapters/sdk.test.mjs"] },
  // needs real PostgreSQL (TEND_TEST_DATABASE_URL); without it the row-level security tests are skipped, so the mutation is not run
  ...(process.env.TEND_TEST_DATABASE_URL ? [
    { id: "M-16", why: "a signed tenant context is no longer bound to its transaction (captured settings can be replayed in later transactions)", file: "src/server/db.ts", find: "     IF nonce <> ${TX_BINDING} THEN RETURN false; END IF;\n", to: "", tests: ["src/server/rls.test.ts"] },
    { id: "M-17", why: "transactions no longer pin search_path, so a temp table left by injected SQL shadows a real table in later requests", file: "src/server/db.ts", find: "=> `SET LOCAL search_path = public, pg_temp; ${isolation.role", to: "=> `${isolation.role", tests: ["src/server/rls.test.ts"] },
    { id: "M-18", why: "production no longer refuses a database login that can regain owner rights", file: "src/server/db.ts", find: "    : strict && t.loginEscalates && !config.dbAllowOwnerLogin ?", to: "    : false as boolean ?", tests: ["src/server/rls.test.ts"] },
    { id: "M-23", why: "session state left by injected SQL (advisory locks, settings) survives on the pooled connection", file: "src/server/db.ts", find: "  const CLEAN = \"SELECT pg_advisory_unlock_all(); RESET ALL\";", to: "  const CLEAN = \"SELECT 1\";", tests: ["src/server/rls.test.ts"] },
  ] : []),
];
const routes = [
  { id: "M-R1", why: "reviews route: the workspace check on the id is removed (any operator can approve any tenant's request)", file: "src/app/api/v1/reviews/[id]/route.ts", find: "  await reviewInWorkspace(db, workspace, id);\n", to: "" },
  { id: "M-R2", why: "agent keys route: the workspace check is removed (any operator can rotate/revoke any tenant's key)", file: "src/app/api/v1/agents/[id]/keys/route.ts", find: "  await agentInWorkspace(db, workspace, id);\n  // Optional", to: "  // Optional" },
];
// A view that renders agent-written text as HTML: xss-ui must report BROKEN on the real page (cookie, routes, waits after hydration),
// which its control pages cannot show. The mutation lives only here; product code never has it.
const ui = [
  { id: "M-U1", why: "oversight: an approval's detail is rendered as HTML (dangerouslySetInnerHTML) instead of text", file: "src/app/(next)/oversight/view.tsx", find: "{a.detail ? <>{a.detail}<span", to: "{a.detail ? <><span dangerouslySetInnerHTML={{ __html: a.detail }} /><span" },
];
const run = (files) => sh(process.execPath, T(...files), { timeout: 300_000 });
let undetected = 0;
const results = [];
// What the real tree holds now, for every file a mutation touches, for the build and for git status as a whole: checked again at the end.
const watched = [...new Set([...unit, ...routes, ...ui].map((m) => m.file)), ".next/BUILD_ID"];
const snapshot = () => [...watched.map((f) => (existsSync(path.join(real, f)) ? readFileSync(path.join(real, f), "utf8") : null)), execFileSync("git", ["status", "--porcelain", "-z"], { cwd: real, encoding: "utf8" })];
const before = snapshot();
// The tenant matrix's verdict on a mutated route. It prints one summary line, TM-1, with the number of requests it made (9752 at 8207c33).
// A matrix that was killed (status null: the timeout, out of memory), crashed or stopped early gave no verdict: INVALID, never a pass.
// The floor, 9000, leaves room for a route list that shrinks a little, not for a run cut short.
const matrixVerdict = ({ status, stdout = "" }, rls, floor = 9000) => {
  const broken = /^\[BROKEN\]/m.test(stdout), requests = Number(/^\[HELD\s*\] TM-1 .*?\((\d+) requests\)/m.exec(stdout)?.[1] ?? 0);
  if (!broken && !(status === 0 && requests >= floor)) return `INVALID: the tenant matrix gave no verdict (exit ${status}, ${requests} requests checked)`;
  // With row-level security (TEND_E2E_DATABASE_URL) the database must hold even without the route's check (defence in depth), so the matrix
  // must still PASS. On the embedded database (no RLS) it must FAIL.
  if (rls) return broken ? "BREACH: with the route check removed, RLS did not hold" : "DETECTED-AND-HELD (route check removed; row-level security still kept tenants apart)";
  return broken ? "DETECTED (tenant matrix fails)" : "UNDETECTED: the tenant matrix still passes";
};
async function mutate(m, check) {
  const file = path.join(root, m.file);
  const original = readFileSync(file, "utf8");
  const edits = m.edits ?? [{ find: m.find, to: m.to }];
  if (!edits.every((e) => original.includes(e.find))) { results.push([m.id, "INVALID (the code it mutates has changed)", m.why]); undetected++; return; }
  // Written as a new file and renamed over the old one, so even a hardlinked copy could not pass the edit on to another file.
  const put = (text) => { writeFileSync(`${file}.mutating`, text); renameSync(`${file}.mutating`, file); };
  put(edits.reduce((text, e) => text.replace(e.find, e.to), original));
  let verdict;
  try { verdict = await check(); } finally { put(original); }
  results.push([m.id, verdict, m.why]);
  if (!verdict.startsWith("DETECTED")) undetected++; // DETECTED-AND-HELD counts as passing
}
if (process.argv.includes("--routes")) {
  for (const m of routes) await mutate(m, async () => {
    const b = await sh("npm", ["run", "build"], { timeout: 400_000 });
    if (b.status !== 0) return "INVALID: the mutated tree did not build (tested nothing)";
    return matrixVerdict(await sh(process.execPath, ["--no-warnings", "redteam/live/tenant-matrix.mjs"], { timeout: 400_000 }), !!process.env.TEND_E2E_DATABASE_URL);
  });
} else if (process.argv.includes("--ui")) {
  for (const m of ui) await mutate(m, async () => {
    const b = await sh("npm", ["run", "build"], { timeout: 900_000 });
    if (b.status !== 0) return "INVALID: the mutated tree did not build (tested nothing)";
    const r = await sh(process.execPath, ["redteam/live/run-all.mjs"], { timeout: 900_000, env: { ...process.env, RT_ONLY: "setup.mjs,xss-ui.mjs", RT_VERBOSE: "1" } });
    // Detected only if the DOM check fails while the page still rendered (oversight showed its markers) and nothing else broke.
    const out = r.stdout ?? "", others = (out.match(/^\[(BROKEN|INCONCLUSIVE)[^\]]*\] (?!X-UI-1 ).*/gm) ?? []);
    if (others.length) return `INVALID: other checks failed too (${others[0].slice(0, 60)})`;
    if (!/^\[HELD\s*\] X-UI-2 \/oversight /m.test(out)) return "INVALID: /oversight did not render its markers (tested nothing)";
    return /^\[BROKEN\] X-UI-1 /m.test(out) ? "DETECTED (xss-ui X-UI-1 fails)" : "UNDETECTED: xss-ui still passes";
  });
} else {
  const base = await run([U, P, "src/server/hardening.test.ts", "src/server/config-hardening.test.ts"]);
  if (base.status !== 0) { console.log("The unmutated tree already fails these tests; fix that first.\n" + base.stdout.split("\n").filter((l) => /^not ok/.test(l)).join("\n")); process.exit(2); }
  const only = (process.argv.find((a) => a.startsWith("--only="))?.slice(7) ?? "").split(",").filter(Boolean);
  for (const m of unit.filter((x) => !only.length || only.includes(x.id))) await mutate(m, async () => {
    const r = await run(m.tests);
    const failing = (r.stdout.match(/^not ok .*/gm) ?? []).length;
    // A run that fails without a failing test (a crash, a missing database) proves nothing about the mutated check.
    return r.status !== 0 && failing > 0 ? `DETECTED (${failing} test(s) fail)` : r.status !== 0 ? "INVALID: the run failed without any failing test (crash or setup error)" : "UNDETECTED: the tests still pass";
  });
}
// The real tree must be exactly as it was (it is never written to; this proves it): otherwise the run fails, whatever was detected.
const after = snapshot(), changed = [...watched, "git status"].filter((f, i) => after[i] !== before[i]);
if (changed.length) { console.log(`\nThe real tree changed during the run: ${changed.join(", ")}. Check it with git diff before committing anything.`); undetected++; }
console.log("\n" + results.map(([id, v, why]) => `${id.padEnd(6)} ${v.padEnd(44)} ${why}`).join("\n"));
console.log(`\n${results.length - undetected}/${results.length} mutations detected`);
process.exit(undetected ? 1 : 0);
