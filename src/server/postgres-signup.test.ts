// Ten sign-ups for one address at the same moment, on real PostgreSQL with a real pool: the unique index decides, the losers are answered like
// any existing address (no error, no hint), and exactly one account, one workspace and one registration record exist.
// Skipped unless TEND_TEST_DATABASE_URL points at a PostgreSQL server on this machine (CI runs it: the postgres job).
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
    await admin.query(`DROP DATABASE ${name} WITH (FORCE)`).catch(() => {});
    await admin.end().catch(() => {});
    throw e;
  }
  const open = db;
  return { db: open, close: async () => { await open.close(); await admin.query(`DROP DATABASE ${name} WITH (FORCE)`); await admin.end(); } };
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
    assert.equal((await t.db.get<{ n: number }>("SELECT COUNT(*)::int AS n FROM events WHERE type = 'account.registered'"))!.n, 1, "one registration on record");
  } finally {
    await t.close();
  }
});
