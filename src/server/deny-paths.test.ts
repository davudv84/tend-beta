// Deny paths that had no test (docs/coverage-baseline.md): a checkpoint whose head was deleted or rewritten, a checkpoint from another history,
// admin routes refused to non-admins, a hostile workspace id in the database context, MFA setup without a key, and tool failures that
// must stay failures. Embedded database; nothing here needs PostgreSQL.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { passwordSignIn, register, setAccess, verifyEmail } from "./accounts.ts";
import { claimToken } from "./authz.ts";
import { verifyAudit, type Checkpoint } from "./audit-chain.ts";
import { allowEventRemoval, memoryDb, type DB } from "./db.ts";
import { bindWorkspace, contextSettings, dbContext, withRequestContext } from "./db-context.ts";
import { executeTool, requestExecution } from "./gateway.ts";
import { HttpError, requireAdmin } from "./http.ts";
import { startEnrollment } from "./mfa.ts";

import { registerAgent, setPolicy } from "./repo.ts";
import { acceptInvitation, inviteMember } from "./members.ts";
import { createSession, currentSession, sessionCookieName, type Session } from "./session.ts";
import type { Role } from "./rbac.ts";

process.env.TEND_ADMIN_TOKEN = "t".repeat(8) + "0123456789abcdefghijklmnop";
process.env.TEND_DEMO = "0";
process.env.TEND_PUBLIC = "0";
process.env.TEND_TRUSTED_PROXY = "1";
delete process.env.TEND_ACCOUNTS;
delete process.env.TEND_ADMIN;

const code = async (p: Promise<unknown>) => { try { await p; return "ok"; } catch (e) { return (e as { code?: string }).code ?? String(e); } };
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

// ---- audit checkpoints ---------------------------------------------------------------------------------------------

async function history(name: string) {
  const db = await memoryDb();
  const { agent } = await registerAgent(db, { name, model: "m", provider: "Custom" });
  await setPolicy(db, agent.id, [{ tool: "t", action: "call", effect: "allow" }], "enforce");
  await setPolicy(db, agent.id, [{ tool: "t", action: "call", effect: "deny" }], "enforce");
  return db;
}
const keep = async (db: DB): Promise<Checkpoint> => {
  const r = await verifyAudit(db);
  assert.equal(r.ok, true);
  const o = r as Extract<typeof r, { ok: true }>;
  return { firstSeq: o.firstChained!, firstHash: o.firstHash!, headSeq: o.headSeq!, head: o.head! };
};
const reason = (r: Awaited<ReturnType<typeof verifyAudit>>) => (r as Extract<typeof r, { ok: false }>).reason;

test("a kept checkpoint catches a deleted HEAD event (tail truncation), which a bare walk accepts", async () => {
  const db = await history("A");
  const cp = await keep(db);
  await db.tx(async (q) => { await allowEventRemoval(q); await q.run("DELETE FROM events WHERE seq = ?", cp.headSeq); });
  assert.equal((await verifyAudit(db)).ok, true, "the shorter log is still a valid chain: only the checkpoint shows it");
  const caught = await verifyAudit(db, 2_000, cp);
  assert.equal(caught.ok, false);
  assert.match(reason(caught), /checkpoint head .* is gone/);
  await db.close();
});

test("a kept checkpoint catches a REWRITTEN head event whose chain was recomputed, which a bare walk accepts", async () => {
  const db = await history("B");
  const cp = await keep(db);
  const last = (await db.get<{ seq: number; id: string; agent_id: string; type: string; at: number; actor: string }>("SELECT seq, id, agent_id, type, at, actor FROM events WHERE seq = ?", cp.headSeq))!;
  const before = (await db.get<{ hash: string }>("SELECT hash FROM events WHERE seq < ? AND hash IS NOT NULL ORDER BY seq DESC LIMIT 1", cp.headSeq))!.hash;
  const data = '{"forged":true}';
  const forged = sha(`${before}|${last.seq}|${last.id}|${last.agent_id}|${last.type}|${last.at}|${last.actor}|${data}`);
  await db.tx(async (q) => { await allowEventRemoval(q); await q.run("UPDATE events SET data = ?, hash = ? WHERE seq = ?", data, forged, last.seq); });
  assert.equal((await verifyAudit(db)).ok, true, "a rewritten head with a valid hash still walks clean: only the checkpoint shows it");
  const caught = await verifyAudit(db, 2_000, cp);
  assert.equal(caught.ok, false);
  assert.match(reason(caught), /rewritten \(head hash differs\)/);
  await db.close();
});

test("a checkpoint from another history never verifies (two logs are not interchangeable)", async () => {
  const a = await history("Tenant A agent");
  const b = await history("Tenant B agent");
  const cpA = await keep(a);
  assert.equal((await verifyAudit(a, 2_000, cpA)).ok, true, "its own checkpoint verifies");
  assert.equal((await verifyAudit(b)).ok, true, "the other log is intact without a checkpoint");
  assert.equal((await verifyAudit(b, 2_000, cpA)).ok, false, "but not against a checkpoint from a different history");
  assert.equal((await verifyAudit(b, 2_000, { head: cpA.head, headSeq: cpA.headSeq })).ok, false, "a head alone is enough to tell them apart");
  await a.close();
  await b.close();
});

// ---- admin routes --------------------------------------------------------------------------------------------------

let ipn = 0;
const post = () => new Request("http://tend.test/api/account/x", { method: "POST", headers: { host: "tend.test", "x-forwarded-for": `10.9.0.${++ipn % 250}` } });
const as = (cookie: string, url = "http://tend.test/api/admin/users") => new Request(url, { headers: { host: "tend.test", cookie: `${sessionCookieName()}=${cookie}` } });
const PW = "correct horse battery";
const tokenIn = (text: string) => /#token=([A-Za-z0-9_-]{43})/.exec(text)![1];

async function member(db: DB, by: Session | undefined, email: string, role: Role) {
  if (by) {
    const { outbox } = await inviteMember(db, post(), by, { email, role });
    await acceptInvitation(db, { token: tokenIn(outbox[0].text), password: PW });
  } else {
    const r = await register(db, post(), { email, password: PW });
    await verifyEmail(db, post(), { token: tokenIn(r.outbox[0].text), password: PW });
    await setAccess(db, post(), (await db.get<{ id: string }>("SELECT id FROM users WHERE email = ?", email))!.id, "approve", "admin");
  }
  const s = await passwordSignIn(db, post(), { email, password: PW });
  return { ...(await currentSession(db, as(s.value)))!, cookie: s.value };
}

/** Every route file that mentions requireAdmin, found in the source: a new admin route is covered the moment it exists. */
function adminRoutes() {
  const root = path.join(import.meta.dirname, "..", "app", "api");
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === "route.ts" && /requireAdmin/.test(readFileSync(p, "utf8"))) found.push(p);
    }
  };
  walk(root);
  return found.sort().map((file) => ({ file, url: "http://tend.test/api" + path.dirname(path.relative(root, file)).replace(/\[(\w+)\]/g, "x_$1").replace(/^\.$/, "").replace(/^/, "/") }));
}

/**
 * The route modules cannot be imported by node (the "@/" alias), so the source is checked: comments stripped, every export must be a
 * method handler wrapped in route(), and in each the guard is the first statement (or the second, after `const db = await getDb();`).
 * Returns the problems found.
 */
export function guardProblems(source: string): string[] {
  const src = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const problems: string[] = [];
  // Written inline: a named function handed to route(), or work in a parameter default (no "=" before the arrow), is not accepted.
  const handlers = [...src.matchAll(/export\s+const\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s*=\s*route\(\s*async\s*\(req[^=]*?\)\s*=>\s*\{/g)];
  // Counted in the stripped source and in the raw one: a "/*" inside a string must not let the stripper hide a handler.
  const exports = [...src.matchAll(/\bexport\b/g)], rawExports = [...source.matchAll(/\bexport\b/g)];
  if (exports.length !== handlers.length || rawExports.length !== handlers.length) problems.push(`${rawExports.length} exports but ${handlers.length} are \`export const METHOD = route(async (req...) => {\``);
  if (!handlers.length) problems.push("no handler");
  for (const h of handlers) {
    const open = h.index! + h[0].length - 1;
    let depth = 0, i = open;
    for (; i < src.length; i++) { if (src[i] === "{") depth++; else if (src[i] === "}" && --depth === 0) break; }
    const stmts = src.slice(open + 1, i).split(";").map((x) => x.trim()).filter(Boolean);
    const guard = /^(const\s*\{[^}]*\}\s*=\s*)?await requireAdmin\(req,\s*(db|await getDb\(\))\)$/;
    const ok = guard.test(stmts[0] ?? "") || (/^const db = await getDb\(\)$/.test(stmts[0] ?? "") && guard.test(stmts[1] ?? ""));
    if (!ok) problems.push(`${h[1]}: requireAdmin is not the first statement`);
  }
  return problems;
}

test("the admin-route scan itself: a commented-out guard, work before the guard and an unguarded extra handler are all found", () => {
  const good = "export const GET = route(async (req) => {\n  const db = await getDb();\n  await requireAdmin(req, db);\n  return json({});\n});";
  assert.deepEqual(guardProblems(good), []);
  assert.deepEqual(guardProblems("export const POST = route(async (req) => {\n  await requireAdmin(req, await getDb());\n  return json({});\n});"), []);
  assert.equal(guardProblems(good.replace("await requireAdmin(req, db);", "// await requireAdmin(req, db);")).length, 1, "commented out");
  assert.equal(guardProblems(good.replace("await requireAdmin(req, db);", "const u = await listUsers(await getDb());\n  await requireAdmin(req, db);")).length, 1, "work before the guard");
  assert.equal(guardProblems(good + "\nexport const DELETE = route(async (req) => {\n  return json({});\n});").length, 1, "unguarded extra handler");
  assert.equal(guardProblems(good + "\nexport async function PUT() {}").length, 1, "an export that is not route()");
  const guarded = "export const POST = route(async (req) => {\n  await requireAdmin(req, await getDb());\n  return json({});\n});";
  assert.deepEqual(guardProblems("const wipe = async () => { await resetDemo(); };\nexport const DELETE = route(wipe);\n" + guarded).length > 0, true, "A: a named handler placed before a guarded one");
  assert.equal(guardProblems('const seed = "seed/*";\nexport const DELETE = route(async (req) => {\n  return json({});\n});\nconst end = "*/";\n' + guarded.replace("export const POST", "export const POST")).length > 0, true, "B: /* inside a string hides a handler from the comment stripper");
  assert.equal(guardProblems(guarded + '\nconst ALL = "seed/*"; export const DELETE = route(async (req) => { await resetDemo(); return json({}); }); const GLOB = "*/seed"; void ALL; void GLOB;').length > 0, true, "B2: the same on one line");
  assert.equal(guardProblems("export const POST = route(async (req, _ctx?, _w = resetDemo()) => {\n  await requireAdmin(req, await getDb());\n  return json({});\n});").length > 0, true, "C: work in a parameter default");
});

test("every route that calls requireAdmin guards each handler first; the admin-token session passes, and a signed-out visitor gets operator_required while an owner, an admin-role member and a viewer get 403 admin_required", async () => {
  const routes = adminRoutes();
  assert.ok(routes.length >= 5, `found ${routes.length} admin routes: ${routes.map((r) => r.url).join(", ")}`);
  for (const r of routes) assert.deepEqual(guardProblems(readFileSync(r.file, "utf8")), [], r.url);
  const db = await memoryDb();
  const owner = await member(db, undefined, "owner@example.com", "owner");
  const admin = await member(db, owner, "adminrole@example.com", "admin");
  const viewer = await member(db, owner, "viewer@example.com", "viewer");
  assert.deepEqual([owner.role, admin.role, viewer.role], ["owner", "admin", "viewer"]);
  const token = await createSession(db, {});
  for (const r of routes) {
    const call = (cookie?: string) => code(withRequestContext(() => requireAdmin(cookie ? as(cookie, r.url) : new Request(r.url, { headers: { host: "tend.test" } }), db)));
    assert.equal(await call(token.value), "ok", `${r.url}: the admin-token session passes`);
    assert.equal(await call(), "operator_required", `${r.url}: signed out`);
    for (const who of [owner, admin, viewer]) assert.equal(await call(who.cookie), "admin_required", `${r.url}: ${who.role} is not the platform admin`);
  }
  await db.close();
});

// ---- database context ----------------------------------------------------------------------------------------------

test("a hostile workspace id never reaches the database settings: the context falls back to the empty workspace (fail closed)", () => {
  const hostile = ["a'b", "ws';--", "a;b", 'a"b', "a b", "ws\n", "\nws", "a\u0000b", "w".repeat(65), "wsа", "ｗs", "ws\u{1f600}", "a/b", "a%27b", "", "../x"];
  for (const id of hostile) {
    withRequestContext(() => {
      assert.throws(() => bindWorkspace(id), /invalid workspace id/, JSON.stringify(id));
      // Defence in depth: even if something sets the field directly, the value written into SQL is revalidated.
      dbContext()!.workspace = id;
      assert.deepEqual(contextSettings(), { workspace: "", system: "off", owner: false }, JSON.stringify(id));
    });
  }
  // Mixed case is a legal workspace id, and the longest legal one (64) passes unchanged.
  for (const id of ["Ws_Mixed.1:2-3", "w".repeat(64), "default"]) withRequestContext(() => { bindWorkspace(id); assert.equal(contextSettings().workspace, id); });
  assert.deepEqual(contextSettings(), { workspace: "", system: "off", owner: false }, "outside any request: nothing visible");
});

// ---- MFA without a key ---------------------------------------------------------------------------------------------

test("MFA setup: in production without TEND_MFA_KEY it is refused (503) and nothing is stored; in development without it the secret is kept as is", async () => {
  const db = await memoryDb();
  const owner = await member(db, undefined, "mfa@example.com", "owner");
  const saved = { env: process.env.NODE_ENV, key: process.env.TEND_MFA_KEY };
  try {
    delete process.env.TEND_MFA_KEY;
    (process.env as Record<string, string>).NODE_ENV = "production";
    const e = await db.tx((q) => startEnrollment(q, owner)).catch((x) => x);
    assert.ok(e instanceof HttpError);
    assert.deepEqual([e.status, e.code], [503, "mfa_unavailable"]);
    assert.equal(await db.get("SELECT 1 FROM user_mfa WHERE user_id = ?", owner.userId), undefined, "no row, so no secret of any kind was stored");
    (process.env as Record<string, string>).NODE_ENV = "test";
    await db.tx((q) => startEnrollment(q, owner));
    assert.match((await db.get<{ secret: string }>("SELECT secret FROM user_mfa WHERE user_id = ?", owner.userId))!.secret, /^plain\./, "development only");
    await db.run("DELETE FROM user_mfa WHERE user_id = ?", owner.userId);
    process.env.TEND_MFA_KEY = "k".repeat(8) + "0123456789abcdefghijklmnopqrstuv";
    await db.tx((q) => startEnrollment(q, owner));
    assert.match((await db.get<{ secret: string }>("SELECT secret FROM user_mfa WHERE user_id = ?", owner.userId))!.secret, /^v1\./, "with a key the secret is sealed, never plain");
  } finally {
    if (saved.env === undefined) delete (process.env as Record<string, string | undefined>).NODE_ENV; else (process.env as Record<string, string>).NODE_ENV = saved.env;
    if (saved.key === undefined) delete process.env.TEND_MFA_KEY; else process.env.TEND_MFA_KEY = saved.key;
    await db.close();
  }
});

// ---- tool failures stay failures -----------------------------------------------------------------------------------

async function toolSetup() {
  const sandbox = mkdtempSync(path.join(tmpdir(), "tend-deny-sandbox-"));
  const notes = mkdtempSync(path.join(tmpdir(), "tend-deny-notes-"));
  process.env.TEND_GATEWAY_SANDBOX_DIR = sandbox;
  process.env.TEND_GATEWAY_NOTES_DIR = notes;
  const db = await memoryDb();
  const { agent } = await registerAgent(db, { name: "Tools", model: "m", provider: "OpenAI" });
  await setPolicy(db, agent.id, ["read_test_file:read", "delete_test_file:delete", "read_note:read", "list_notes:list"].map((s) => ({ tool: s.split(":")[0], action: s.split(":")[1], effect: "allow" })), "enforce");
  const go = async (tool: string, params: object) => {
    const { view } = await requestExecution(db, agent, { tool, params }, null);
    assert.equal(view.status, "approved", tool);
    const { token } = (await claimToken(db, agent, view.id)).view as unknown as { token: string };
    try {
      await executeTool(db, agent, { authorizationId: view.id, token, tool, params });
    } catch (e) {
      return { view, token, error: e as HttpError };
    }
    return assert.fail(`${tool} was expected to fail`);
  };
  const cleanup = async () => {
    delete process.env.TEND_GATEWAY_SANDBOX_DIR;
    delete process.env.TEND_GATEWAY_NOTES_DIR;
    await db.close();
    rmSync(sandbox, { recursive: true, force: true });
    rmSync(notes, { recursive: true, force: true });
  };
  return { db, agent, sandbox, notes, go, cleanup };
}

test("a tool that cannot do its job fails closed: 502 with a short reason, the approval is spent, the failure is recorded, and no path or text leaks", async () => {
  const t = await toolSetup();
  try {
    mkdirSync(path.join(t.sandbox, "adir"));
    writeFileSync(path.join(t.sandbox, "keep.txt"), "KEEP ME\n");
    // The file's text really is readable, so its absence from the log below means something.
    const { view: rv } = await requestExecution(t.db, t.agent, { tool: "read_test_file", params: { path: "keep.txt" } }, null);
    const rt = (await claimToken(t.db, t.agent, rv.id)).view as unknown as { token: string };
    const read = await executeTool(t.db, t.agent, { authorizationId: rv.id, token: rt.token, tool: "read_test_file", params: { path: "keep.txt" } });
    assert.equal((read.result as { text: string }).text, "KEEP ME\n");
    // The caller only ever learns "tool_error" (no oracle for which files exist); the specific cause stays inside the gateway.
    const cases: [string, object, string][] = [
      ["read_test_file", { path: "missing.txt" }, "tool_error"],
      ["read_test_file", { path: "adir" }, "tool_error"], // a folder is not a file
      ["delete_test_file", { path: "missing.txt" }, "tool_error"],
      ["read_note", { name: "missing" }, "tool_error"],
    ];
    for (const [tool, params, why] of cases) {
      const r = await t.go(tool, params);
      assert.equal(r.error.status, 502, `${tool} ${JSON.stringify(params)}`);
      assert.equal(r.error.code, "execution_failed");
      assert.equal(r.error.extra?.reason, why);
      // spent: the same token cannot try again
      await assert.rejects(executeTool(t.db, t.agent, { authorizationId: r.view.id, token: r.token, tool, params }), (e: HttpError) => e.status === 403 || e.status === 409);
    }
    assert.deepEqual(readdirSync(t.sandbox).sort(), ["adir", "keep.txt"], "failed calls leave the sandbox as they found it");
    // the sandbox directory vanishes after approval; the notes folder too
    rmSync(t.sandbox, { recursive: true, force: true });
    rmSync(t.notes, { recursive: true, force: true });
    assert.equal((await t.go("read_test_file", { path: "keep.txt" })).error.extra?.reason, "tool_error");
    assert.equal((await t.go("list_notes", {})).error.extra?.reason, "tool_error");
    const events = (await t.db.all<{ data: string }>("SELECT data FROM events WHERE type = 'tool.called'")).map((r) => r.data).join("\n");
    assert.ok(events.includes('"outcome":"success"'), "the successful read is in the same log");
    assert.equal((events.match(/"outcome":"failure"/g) ?? []).length, 6, "one recorded failure per attempt");
    assert.ok(!events.includes(t.sandbox) && !events.includes(t.notes) && !/tend_az_/.test(events) && !events.includes("KEEP ME"), "no path, token or file text in the log");
  } finally {
    await t.cleanup();
  }
});

// ---- sign-up race (the PostgreSQL version is in postgres-signup.test.ts) -------------------------------------------

test("a sign-up that loses the race on one address is answered like any existing address: same answer, no error, one account", async () => {
  const db = await memoryDb();
  const email = "race@example.com";
  const other = await memoryDb();
  const answer = (await register(other, post(), { email: "other@example.com", password: PW })).result;
  await other.close();
  let armed = false;
  // The address is free when this sign-up looks, and taken (by a concurrent sign-up that committed) when it inserts.
  const racing = { ...db, get: async (sql: string, ...p: unknown[]) => {
    const r = await db.get(sql, ...p);
    if (!armed && /FROM users WHERE email/.test(sql)) {
      armed = true;
      await db.run("INSERT INTO workspaces (id, name, created_at) VALUES ('ws_winner', ?, 1)", email);
      await db.run("INSERT INTO users (id, email, password_hash, workspace_id, created_at, password_changed_at) VALUES ('u_winner', ?, 'x', 'ws_winner', 1, 1)", email);
    }
    return r;
  } } as unknown as DB;
  const lost = await register(racing, post(), { email, password: PW });
  assert.deepEqual(lost.result, answer, "the same answer as for a fresh address");
  assert.deepEqual(lost.outbox, [], "no mail goes to the loser, and nothing says the address exists");
  assert.equal((await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE email = ?", email))!.n, 1);
  assert.equal((await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM workspaces WHERE name = ?", email))!.n, 1, "the loser's workspace was rolled back with it");
  await db.close();
});
