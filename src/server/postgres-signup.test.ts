// Ten sign-ups for one address at the same moment, on real PostgreSQL with a real pool: the unique index decides, the losers are answered like
// any existing address (no error, no hint), and exactly one account, one workspace and one registration record exist.
// CI-verified only (no local PostgreSQL). Skipped unless TEND_TEST_DATABASE_URL points at a PostgreSQL server on this machine (CI runs it: the postgres job).
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import pg from "pg";
import { register } from "./accounts.ts";
import { migrate, postgres, type DB } from "./db.ts";

process.env.TEND_ADMIN_TOKEN = "t".repeat(8) + "0123456789abcdefghijklmnop";
process.env.TEND_DEMO = "0";
process.env.TEND_TRUSTED_PROXY = "1";
delete process.env.TEND_ACCOUNTS;

const URL_ = process.env.TEND_TEST_DATABASE_URL ?? "";
const skip = URL_ ? false : "set TEND_TEST_DATABASE_URL (or run `npm run test:postgres`) to test against real PostgreSQL";

async function tempDb() {
  const host = new URL(URL_).hostname;
  if (!["127.0.0.1", "localhost", "[::1]", "::1", ""].includes(host)) throw new Error(`TEND_TEST_DATABASE_URL must point at this machine, not ${host}`);
  const admin = new pg.Client({ connectionString: URL_ });
  await admin.connect();
  const name = `tend_test_${randomBytes(6).toString("hex")}`;
  const u = new URL(URL_);
  u.pathname = `/${name}`;
  let db: DB | undefined;
  try {
    await admin.query(`CREATE DATABASE ${name}`);
    db = await postgres(u.toString());
    await migrate(db);
  } catch (e) {
    await db?.close().catch(() => {});
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`).catch(() => {});
    await admin.end().catch(() => {});
    throw e;
  }
  const open = db;
  return { db: open, url: u.toString(), close: async () => { await open.close(); await admin.query(`DROP DATABASE ${name} WITH (FORCE)`); await admin.end(); } };
}

test("ten sign-ups for one address at once on a real pool: every one is answered the same, exactly one account and workspace exist", { skip }, async () => {
  const t = await tempDb();
  try {
    // Open every pool connection first: a cold pool connects lazily and quietly serialises "parallel" work.
    await Promise.all(Array.from({ length: 4 }, () => t.db.get("SELECT pg_sleep(0.15)")));
    const email = "race@example.com";
    const from = (i: number) => new Request("http://tend.test/api/account/x", { method: "POST", headers: { host: "tend.test", "x-forwarded-for": `10.8.${i}.1` } });
    const out = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => register(t.db, from(i), { email, password: "correct horse battery" })));
    assert.deepEqual(out.filter((o) => o.status === "rejected").map((o) => (o as PromiseRejectedResult).reason?.message), [], "no sign-up fails, whoever loses");
    const answers = new Set(out.map((o) => JSON.stringify((o as PromiseFulfilledResult<Awaited<ReturnType<typeof register>>>).value.result)));
    assert.equal(answers.size, 1, "one answer for every caller");
    const n = async (sql: string) => (await t.db.get<{ n: number }>(sql, email))!.n;
    assert.equal(await n("SELECT COUNT(*)::int AS n FROM users WHERE email = ?"), 1);
    assert.equal(await n("SELECT COUNT(*)::int AS n FROM workspaces WHERE name = ?"), 1, "a losing sign-up leaves no workspace behind");
    assert.equal((await t.db.get<{ n: number }>("SELECT COUNT(*)::int AS n FROM auth_events WHERE type = 'account.registered'"))!.n, 1, "one registration on record");
  } finally {
    await t.close();
  }
});

test("a sign-up that is forced to lose the race (the winner's row is held open, then committed): the same answer as any new address, one account, no workspace left behind", { skip }, async () => {
  const t = await tempDb();
  const winner = new pg.Client({ connectionString: t.url });
  try {
    await winner.connect();
    const email = "forced@example.com";
    const from = (ip: string) => new Request("http://tend.test/api/account/x", { method: "POST", headers: { host: "tend.test", "x-forwarded-for": ip } });
    const normal = (await register(t.db, from("10.7.0.1"), { email: "normal@example.com", password: "correct horse battery" })).result;
    await winner.query("BEGIN");
    await winner.query("INSERT INTO workspaces (id, name, created_at) VALUES ('ws_winner', $1, 1)", [email]);
    await winner.query("INSERT INTO users (id, email, password_hash, workspace_id, created_at, password_changed_at) VALUES ('u_winner', $1, 'x', 'ws_winner', 1, 1)", [email]);
    const loser = register(t.db, from("10.7.0.2"), { email, password: "correct horse battery" });
    loser.catch(() => {}); // settled below; an early rejection must not be reported as unhandled
    let waiting = 0;
    for (let i = 0; i < 100 && !waiting; i++) {
      waiting = (await t.db.get<{ n: number }>("SELECT COUNT(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND wait_event = 'transactionid'"))!.n;
      if (!waiting) await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(waiting > 0, "the sign-up is blocked on the winner's row, so the unique-violation path is really the one under test");
    await winner.query("COMMIT");
    const lost = await loser;
    assert.deepEqual(lost.result, normal, "the same answer as for a new address");
    assert.deepEqual(lost.outbox, [], "nothing is mailed and nothing says the address exists");
    const n = async (sql: string) => (await t.db.get<{ n: number }>(sql, email))!.n;
    assert.equal(await n("SELECT COUNT(*)::int AS n FROM users WHERE email = ?"), 1);
    assert.equal(await n("SELECT COUNT(*)::int AS n FROM workspaces WHERE name = ?"), 1, "the loser's workspace was rolled back");
  } finally {
    await winner.end().catch(() => {});
    await t.close();
  }
});
