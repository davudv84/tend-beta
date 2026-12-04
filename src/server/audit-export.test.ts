// The customer's own audit export (GET /api/v1/audit, exportWorkspaceAudit): a workspace gets its own events with the values to recompute each
// row's hash and a head checkpoint, never another workspace's rows. The chain spans workspaces, so continuity is deliberately not claimed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { exportWorkspaceAudit, recomputeHash, verifyAudit, type ExportRow } from "./audit-chain.ts";
import { memoryDb, type DB } from "./db.ts";
import { requestAuthorization } from "./authz.ts";
import { registerAgent, setPolicy } from "./repo.ts";
import { authAgent } from "./agent-auth.ts";

const RULES = [{ tool: "send_email", action: "send", effect: "approve" }];
const recomputes = (r: ExportRow) => r.hash === recomputeHash(r.prevHash, { seq: r.seq, id: r.id, agent_id: r.agentId, type: r.type, at: r.at, actor: r.actor, data: r.data }, r.chain);

async function two(db: DB) {
  for (const w of ["ws_a", "ws_b"]) await db.run("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, 0)", w, w);
  const ra = await registerAgent(db, { name: "A", model: "m", provider: "Custom" }, "u", "ws_a");
  const rb = await registerAgent(db, { name: "B", model: "m", provider: "Custom" }, "u", "ws_b");
  for (const r of [ra, rb]) await setPolicy(db, r.agent.id, RULES, "enforce");
  const asKey = async (key: string) => (await authAgent(db, new Request("http://tend.test/api/v1/authorizations", { headers: { authorization: `Bearer ${key}` } })))!;
  // interleaved, so rows of one workspace sit between rows of the other in the global chain
  for (let i = 0; i < 3; i++)
    for (const key of [ra.apiKey, rb.apiKey]) await requestAuthorization(db, await asKey(key), { tool: "send_email", action: "send", resource: `r${i}` }, null);
  return { a: ra.agent.id, b: rb.agent.id };
}

test("AUD-X1 a workspace exports only its own events; every row recomputes; prevHash links across the other workspace's rows", async () => {
  const db = await memoryDb();
  const w = await two(db);
  const ea = await exportWorkspaceAudit(db, "ws_a", 0, 500), eb = await exportWorkspaceAudit(db, "ws_b", 0, 500);
  assert.ok(ea.rows.length > 3 && eb.rows.length > 3);
  assert.ok(ea.rows.every((r) => r.agentId === w.a), "only A's agent");
  assert.ok(eb.rows.every((r) => r.agentId === w.b), "only B's agent");
  assert.ok(!ea.rows.some((r) => eb.rows.some((x) => x.seq === r.seq)));
  for (const r of [...ea.rows, ...eb.rows]) assert.ok(recomputes(r), `row #${r.seq} recomputes`);
  const gap = ea.rows.find((r, i) => i > 0 && r.seq !== ea.rows[i - 1].seq + 1)!;
  assert.ok(gap, "the workspaces' events interleave");
  assert.equal(gap.prevHash, eb.rows.find((x) => x.seq === gap.seq - 1)!.hash, "the predecessor of an A row is a B row's hash, which A can only take as given");
  assert.deepEqual(ea.head, { seq: ea.rows.at(-1)!.seq, hash: ea.rows.at(-1)!.hash });
  const edited = { ...ea.rows[1], data: ea.rows[1].data.replace(/.$/, " }") };
  assert.equal(recomputes(edited), false, "an edited row no longer matches its hash");
  assert.deepEqual(await exportWorkspaceAudit(db, "ws_nobody", 0, 10), { rows: [], next: null, head: null });
  await db.close();
});

test("AUD-X2 paging: the cursor walks all rows once, and a stored head can be fetched again", async () => {
  const db = await memoryDb();
  await two(db);
  const all = (await exportWorkspaceAudit(db, "ws_a", 0, 500)).rows;
  const seen: number[] = [];
  for (let after = 0, n: number | null = 0; n !== null; after = n!) {
    const p = await exportWorkspaceAudit(db, "ws_a", after, 2);
    seen.push(...p.rows.map((r) => r.seq));
    n = p.next;
    if (n === null) break;
  }
  assert.deepEqual(seen, all.map((r) => r.seq));
  const head = (await exportWorkspaceAudit(db, "ws_a", 0, 1)).head!;
  const again = (await exportWorkspaceAudit(db, "ws_a", head.seq - 1, 1)).rows[0];
  assert.deepEqual([again.seq, again.hash], [head.seq, head.hash]);
  await db.close();
});

test("AUD-X3 documented limit: a local rewrite of a customer row that recomputes only its own hash passes every customer-side check; the platform's verifyAudit catches it", async () => {
  const db = await memoryDb();
  await two(db);
  const before = await exportWorkspaceAudit(db, "ws_a", 0, 500);
  const bSeqs = new Set((await exportWorkspaceAudit(db, "ws_b", 0, 500)).rows.map((r) => r.seq));
  const victim = before.rows.find((r) => bSeqs.has(r.seq + 1) && r.seq !== before.head!.seq)!;
  assert.ok(victim, "an A row followed by a B row, not A's head");
  const forged = victim.data.replace(/}$/, ',"FORGED":true}');
  assert.notEqual(forged, victim.data);
  const hash = recomputeHash(victim.prevHash, { seq: victim.seq, id: victim.id, agent_id: victim.agentId, type: victim.type, at: victim.at, actor: victim.actor, data: forged }, victim.chain);
  await db.exec("ALTER TABLE events DISABLE TRIGGER USER"); // what only a database owner can do
  await db.run("UPDATE events SET data = ?, hash = ? WHERE seq = ?", forged, hash, victim.seq);
  await db.exec("ALTER TABLE events ENABLE TRIGGER USER");
  const after = await exportWorkspaceAudit(db, "ws_a", 0, 500);
  assert.ok(after.rows.find((r) => r.seq === victim.seq)!.data.includes("FORGED"));
  assert.ok(after.rows.every(recomputes), "every customer-side recompute still passes");
  assert.deepEqual(after.head, before.head, "the kept head is unchanged");
  const v = await verifyAudit(db);
  assert.equal(v.ok, false, "only the whole-chain check sees it");
  assert.equal((v as { brokenAt: number }).brokenAt, victim.seq + 1, "it breaks at the successor, which belongs to the other workspace");
  await db.close();
});

test("AUD-X4 the export request: page limits are validated, and the rate limit is per account, not per session", async () => {
  const { auditExportPage, AUDIT_EXPORT_MAX_PAGE, AUDIT_EXPORTS_PER_MINUTE } = await import("./audit-export.ts");
  const db = await memoryDb();
  await two(db);
  const get = (s: { userId: string | null; workspace: string }, q = "") => auditExportPage(db, s, `http://tend.test/api/v1/audit${q}`).then(() => "ok", (e: { code?: string }) => e.code);
  const u = { userId: "user_1", workspace: "ws_a" };
  assert.equal(await get(u, `?limit=${AUDIT_EXPORT_MAX_PAGE}`), "ok");
  assert.equal(await get(u, `?limit=${AUDIT_EXPORT_MAX_PAGE + 1}`), "invalid_limit");
  assert.equal(await get(u, "?limit=0"), "invalid_limit");
  assert.equal(await get(u, "?after=-1"), "invalid_after");
  assert.equal(await get(u, "?limit=abc"), "invalid_limit");
  for (let i = 0; i < AUDIT_EXPORTS_PER_MINUTE; i++) await get(u);
  assert.equal(await get(u), "rate_limited");
  assert.equal(await get({ userId: "user_2", workspace: "ws_b" }), "ok", "another account has its own budget");
  await db.close();
});
