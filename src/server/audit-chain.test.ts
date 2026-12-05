// The event log's hash chain: intact after normal use (single and batched inserts), and broken by any change, removal or insertion.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { logCheckpoint, verifyAudit, type Checkpoint } from "./audit-chain.ts";
import { afterResponse, json, route } from "./http.ts";
import { allowEventRemoval, MIGRATIONS, memoryDb, pglite } from "./db.ts";
import { seedDemo } from "./demo.ts";
import { registerAgent, setPolicy } from "./repo.ts";

process.env.TEND_DEMO = "1"; // the demo seed writes hundreds of events in batched inserts

async function withHistory() {
  const db = await memoryDb();
  await seedDemo(db, Date.now()); // many events in batched inserts
  const r = await registerAgent(db, { name: "A", model: "m", provider: "Custom" });
  await setPolicy(db, r.agent.id, [{ tool: "t", action: "call", effect: "allow" }], "enforce");
  return db;
}
const tamper = (db: Awaited<ReturnType<typeof memoryDb>>, sql: string) => db.tx(async (q) => { await allowEventRemoval(q); await q.run(sql); });

test("normal use keeps the chain intact, batched inserts included, and gives a head hash to keep elsewhere", async () => {
  const db = await withHistory();
  const r = await verifyAudit(db, 7); // a small batch also walks page boundaries
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(r.checked > 20);
  assert.match((r as { head: string }).head, /^[0-9a-f]{64}$/);
  await db.close();
});

test("changing, removing or inserting an event is detected at that event", async () => {
  for (const [what, sql] of [
    ["changed data", "UPDATE events SET data = '{\"forged\":true}' WHERE seq = (SELECT seq FROM events ORDER BY seq LIMIT 1 OFFSET 5)"],
    ["changed type", "UPDATE events SET type = 'agent.resumed' WHERE seq = (SELECT seq FROM events ORDER BY seq LIMIT 1 OFFSET 6)"],
    ["removed", "DELETE FROM events WHERE seq = (SELECT seq FROM events ORDER BY seq LIMIT 1 OFFSET 7)"],
    ["hash wiped", "UPDATE events SET hash = NULL WHERE seq = (SELECT seq FROM events ORDER BY seq LIMIT 1 OFFSET 8)"],
  ] as const) {
    const db = await withHistory();
    await tamper(db, sql);
    const r = await verifyAudit(db);
    assert.equal(r.ok, false, what);
    await db.close();
  }
});

test("the log stays append-only for ordinary statements: no change without the maintenance flag", async () => {
  const db = await withHistory();
  await assert.rejects(db.run("UPDATE events SET data = '{}'"));
  await assert.rejects(db.run("DELETE FROM events"));
  assert.equal((await verifyAudit(db)).ok, true);
  await db.close();
});

const checkpointOf = (r: Awaited<ReturnType<typeof verifyAudit>>): Checkpoint => {
  assert.equal(r.ok, true);
  const o = r as Extract<typeof r, { ok: true }>;
  return { firstSeq: o.firstChained!, firstHash: o.firstHash!, headSeq: o.headSeq!, head: o.head! };
};

test("a kept checkpoint catches an altered OLDEST event — which a bare walk, and the head hash, miss", async () => {
  const db = await withHistory();
  const cp = checkpointOf(await verifyAudit(db));
  // Alter the oldest event's data but LEAVE its stored hash: the chain still links and the head is unchanged.
  await tamper(db, "UPDATE events SET data = '{\"evil\":1}' WHERE seq = (SELECT MIN(seq) FROM events WHERE hash IS NOT NULL)");
  const bare = await verifyAudit(db);
  assert.equal(bare.ok, true, "the anchor is unverifiable without a checkpoint (this is the gap being closed)");
  assert.equal((bare as Extract<typeof bare, { ok: true }>).head, cp.head, "head hash is unchanged, so it misses it too");
  const caught = await verifyAudit(db, 2_000, cp);
  assert.equal(caught.ok, false);
  assert.match((caught as Extract<typeof caught, { ok: false }>).reason, /oldest kept event was altered/);
  await db.close();
});

test("a kept checkpoint catches a deleted PREFIX of the log — which a bare walk, and the head hash, miss", async () => {
  const db = await withHistory();
  const cp = checkpointOf(await verifyAudit(db));
  await tamper(db, "DELETE FROM events WHERE seq IN (SELECT seq FROM events ORDER BY seq LIMIT 3)");
  const bare = await verifyAudit(db);
  assert.equal(bare.ok, true, "the next survivor becomes the anchor, so a bare walk still passes (the gap)");
  assert.equal((bare as Extract<typeof bare, { ok: true }>).head, cp.head, "head hash is unchanged by a prefix deletion");
  const caught = await verifyAudit(db, 2_000, cp);
  assert.equal(caught.ok, false);
  assert.match((caught as Extract<typeof caught, { ok: false }>).reason, /oldest kept events were removed/);
  await db.close();
});

test("a kept checkpoint catches an INTERIOR event deleted and the chain recomputed (the sophisticated rewrite)", async () => {
  const db = await withHistory();
  const cp = checkpointOf(await verifyAudit(db));
  const rows = await db.all<{ seq: number; id: string; agent_id: string; type: string; at: number; actor: string; data: string }>(
    "SELECT seq, id, agent_id, type, at, actor, data FROM events ORDER BY seq");
  const dropAt = rows[Math.floor(rows.length / 2)].seq; // an interior event
  await db.tx(async (q) => {
    await allowEventRemoval(q);
    await q.run("DELETE FROM events WHERE seq = ?", dropAt);
    // Recompute every surviving hash forward exactly like the v2 trigger, so the chain re-links.
    let prev = "";
    for (const r of rows.filter((x) => x.seq !== dropAt)) {
      const h = createHash("sha256").update(`${prev}|${r.seq}|${r.id}|${r.agent_id}|${r.type}|${r.at}|${r.actor}|${r.data}`, "utf8").digest("hex");
      await q.run("UPDATE events SET hash = ? WHERE seq = ?", h, r.seq);
      prev = h;
    }
  });
  assert.equal((await verifyAudit(db)).ok, true, "the recomputed chain is self-consistent");
  const caught = await verifyAudit(db, 2_000, cp);
  assert.equal(caught.ok, false, "but it no longer leads to the head you kept, or a seq gap shows before it");
  await db.close();
});

// The migration that binds seq into the hash, found by what it does (later migrations may follow it).
const V2 = MIGRATIONS.findIndex((m) => m.includes("events.chain.v2_after"));

test("events written after the seq-binding migration verify across the v1→v2 boundary, and tampering either side is caught", async () => {
  const db = await pglite(); // raw, so we can stop one migration short of seq-binding
  for (let i = 0; i < V2; i++) await db.exec(MIGRATIONS[i]);
  await db.run("INSERT INTO agents (id, profile, origin, created_at, workspace_id) VALUES ('a', '{}', 'connected', 0, 'default')");
  const add = (id: string, data = "{}") => db.run("INSERT INTO events (id, agent_id, type, at, actor, data) VALUES (?, 'a', 'test', 1, 'system', ?)", id, data);
  for (let i = 0; i < 5; i++) await add(`v1-${i}`); // v1 hashes (no seq), under the old trigger
  await db.exec(MIGRATIONS[V2]); // records the boundary, swaps the trigger to v2
  for (let i = 0; i < 5; i++) await add(`v2-${i}`); // v2 hashes (seq bound in)
  assert.equal((await verifyAudit(db)).ok, true, "the whole chain verifies across the boundary");
  // tamper a pre-boundary (v1) interior event
  await tamper(db, "UPDATE events SET data = '{\"x\":1}' WHERE id = 'v1-2'");
  assert.equal((await verifyAudit(db)).ok, false, "a v1-side change is caught");
  await db.close();
  // and a post-boundary (v2) change, on a fresh build
  const db2 = await pglite();
  for (let i = 0; i < V2; i++) await db2.exec(MIGRATIONS[i]);
  await db2.run("INSERT INTO agents (id, profile, origin, created_at, workspace_id) VALUES ('a', '{}', 'connected', 0, 'default')");
  await db2.run("INSERT INTO events (id, agent_id, type, at, actor, data) VALUES ('v1-only', 'a', 'test', 1, 'system', '{}')");
  await db2.exec(MIGRATIONS[V2]);
  for (let i = 0; i < 3; i++) await db2.run("INSERT INTO events (id, agent_id, type, at, actor, data) VALUES (?, 'a', 'test', 1, 'system', '{}')", `v2-${i}`);
  await db2.tx(async (q) => { await allowEventRemoval(q); await q.run("UPDATE events SET data = '{\"x\":1}' WHERE id = 'v2-1'"); });
  assert.equal((await verifyAudit(db2)).ok, false, "a v2-side change is caught");
  await db2.close();
});

// SF-03: the server writes the checkpoint to the log stream itself.
const fresh = () => { delete (globalThis as { __tendCp?: unknown }).__tendCp; };
const lines = async (db: Awaited<ReturnType<typeof memoryDb>>, at: number) => { const out: string[] = []; await logCheckpoint(db, at, (l) => out.push(l)); return out.map((l) => JSON.parse(l)); };

test("CP-1 the logged checkpoint line holds values verifyAudit accepts as a checkpoint", async () => {
  fresh();
  const db = await withHistory();
  const [line] = await lines(db, Date.now());
  assert.equal(line.tend, "audit.checkpoint");
  assert.deepEqual(Object.keys(line).sort(), ["at", "firstHash", "firstSeq", "head", "headSeq", "tend"]);
  const cp: Checkpoint = { firstSeq: line.firstSeq, firstHash: line.firstHash, head: line.head, headSeq: line.headSeq };
  assert.equal((await verifyAudit(db, 2_000, cp)).ok, true);
  const bare = await verifyAudit(db);
  assert.ok(bare.ok && bare.head === line.head && bare.headSeq === line.headSeq && bare.firstHash === line.firstHash && bare.firstChained === line.firstSeq, "the same four values a full walk gives");
  await db.close();
});

test("CP-2 the drill: the owner deletes the oldest events; a bare walk passes, the logged checkpoint catches it", async () => {
  fresh();
  const db = await withHistory();
  const [line] = await lines(db, Date.now());
  await tamper(db, "DELETE FROM events WHERE seq IN (SELECT seq FROM events ORDER BY seq LIMIT 3)");
  assert.equal((await verifyAudit(db)).ok, true, "a bare walk is blind to it");
  const pinned = await verifyAudit(db, 2_000, { firstSeq: line.firstSeq, firstHash: line.firstHash, head: line.head, headSeq: line.headSeq });
  assert.equal(pinned.ok, false);
  assert.match((pinned as { reason: string }).reason, /oldest kept events were removed/);
  await db.close();
});

test("CP-3 at most one line an hour, and none when no event was written since the last", async () => {
  fresh();
  const db = await withHistory();
  const t = Date.now();
  assert.equal((await lines(db, t)).length, 1);
  await registerAgent(db, { name: "B", model: "m", provider: "Custom" });
  assert.equal((await lines(db, t + 59 * 60_000)).length, 0, "new events, but not yet an hour");
  assert.equal((await lines(db, t + 61 * 60_000)).length, 1, "an hour on, with new events");
  assert.equal((await lines(db, t + 123 * 60_000)).length, 0, "an hour on, no new events");
  await db.close();
});

test("CP-4 through route(): the line is written after a request on an open database, and a failing read never reaches the caller", async () => {
  const saved = console.warn; const g = globalThis as { __tendDb?: unknown };
  const seen: string[] = [];
  console.warn = (l: string) => { seen.push(String(l)); };
  const handler = route(async () => json({ ok: 1 }));
  const call = async () => { const r = await handler(new Request("http://tend.test/api/x"), {}); await new Promise((r2) => setTimeout(r2, 100)); return r; };
  try {
    fresh();
    const db = await withHistory();
    g.__tendDb = Promise.resolve(db);
    assert.equal((await call()).status, 200);
    assert.equal(seen.filter((l) => l.includes('"audit.checkpoint"')).length, 1);
    fresh();
    const down = async () => { throw new Error("down"); };
    g.__tendDb = Promise.resolve({ get: down, all: down, run: down });
    const r = await call();
    assert.deepEqual([r.status, await r.json()], [200, { ok: 1 }], "the request is untouched");
    await db.close();
  } finally { console.warn = saved; g.__tendDb = undefined; fresh(); }
});

test("CP-5 the checkpoint is registered after the route's own after-response work, so a slow read cannot be ahead of it", async () => {
  const saved = console.warn; const g = globalThis as { __tendDb?: unknown };
  const order: string[] = [];
  console.warn = () => {};
  try {
    fresh();
    const real = await withHistory();
    g.__tendDb = Promise.resolve({ ...real, get: async (sql: string, ...p: unknown[]) => { order.push("checkpoint read"); await new Promise((r) => setTimeout(r, 200)); return real.get(sql, ...p); } });
    const handler = route(async () => { await afterResponse(async () => { order.push("mail"); }); return json({ ok: 1 }); });
    await handler(new Request("http://tend.test/api/x"), {});
    await new Promise((r) => setTimeout(r, 500));
    assert.deepEqual(order.slice(0, 2), ["mail", "checkpoint read"]);
    await real.close();
  } finally { console.warn = saved; g.__tendDb = undefined; fresh(); }
});

test("CP-6 a new instance on an empty chain writes its line once events exist, within the hour; failed or empty attempts wait a minute, not every request", async () => {
  fresh();
  const real = await memoryDb();
  let reads = 0, down = false;
  const q = { ...real, get: (sql: string, ...p: unknown[]) => { reads++; return down ? Promise.reject(new Error("down")) : real.get(sql, ...p); } } as typeof real;
  const t = Date.now();
  assert.equal((await lines(q, t)).length, 0, "empty chain: no line");
  const r1 = reads;
  await lines(q, t + 10_000);
  assert.equal(reads, r1, "no new read within the minute");
  await registerAgent(real, { name: "A", model: "m", provider: "Custom" });
  assert.equal((await lines(q, t + 61_000)).length, 1, "events now exist: the line comes within the same hour");
  fresh(); down = true;
  await assert.rejects(lines(q, t));
  const r2 = reads;
  await lines(q, t + 5_000).catch(() => {});
  assert.equal(reads, r2, "a failed read is not retried on the next request");
  await assert.rejects(lines(q, t + 61_000));
  assert.ok(reads > r2, "but after the back-off");
  await real.close();
});

test("CP-7 while the database is failing to open, requests queue one check a minute, not one each", async () => {
  const saved = console.error; const g = globalThis as { __tendDb?: unknown };
  let errors = 0;
  console.error = () => { errors++; };
  try {
    fresh();
    g.__tendDb = Promise.reject(new Error("cannot open")); (g.__tendDb as Promise<unknown>).catch(() => {});
    const handler = route(async () => json({ ok: 1 }));
    for (let i = 0; i < 5; i++) await handler(new Request("http://tend.test/api/x"), {});
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(errors, 1, "one failed background check, not five");
  } finally { console.error = saved; g.__tendDb = undefined; fresh(); }
});
