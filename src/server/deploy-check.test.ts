// The deployment check (src/server/deploy-check.mjs, scripts/deploy-check.mjs): validates the real variables inside a Vercel deployment and
// probes both database logins read-only before anything is written. Pure tests always run; the probes run against real PostgreSQL when
// TEND_TEST_DATABASE_URL points at a local superuser (as rls.test.ts).
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import pg from "pg";
import { getDb, migrate, MIGRATIONS, postgres, RLS_TABLES, runtimeGrantsSql } from "./db.ts";
import { createHash } from "node:crypto";
import { AUDIT_TABLES, BUILTINS, checkTargets, probeIsolation, probeOwner, probeRuntime, RLS_TABLES as CHECK_RLS_TABLES, SCHEMA_VERSION, TEND_FUNCTIONS, TEND_TABLES } from "./deploy-check.mjs";
import { CHECK_ONLY_MARKER, connectReason, missingDatabase, runDeployCheck } from "../../scripts/deploy-check.mjs";

const PW_RT = `rt_${randomBytes(12).toString("hex")}`, PW_OWN = `own_${randomBytes(12).toString("hex")}`;
const EP = "ep-quiet-sky-a1b2c3d4", PROD = "ep-bold-main-z9y8x7w6";
const neon = (user: string, pw: string, ep: string, pooled: boolean, db = "tend_preview") =>
  `postgresql://${user}:${pw}@${ep}${pooled ? "-pooler" : ""}.eu-central-1.aws.neon.tech/${db}?sslmode=require`;
const good = {
  VERCEL: "1", VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "security/release-redesign",
  DATABASE_URL: neon("tend_runtime", PW_RT, EP, true), DATABASE_MIGRATE_URL: neon("neondb_owner", PW_OWN, EP, false),
  TEND_EXPECT_DB: "tend_preview", TEND_EXPECT_NEON_ENDPOINT: EP, TEND_EXPECT_RUNTIME_USER: "tend_runtime", TEND_EXPECT_MIGRATE_USER: "neondb_owner",
  TEND_PRODUCTION_NEON_ENDPOINT: PROD,
};
const leaksNothing = (lines: string[]) => {
  const all = lines.join("\n");
  for (const secret of [PW_RT, PW_OWN, "aws.neon.tech", "db.example.com", "postgresql://"]) assert.ok(!all.includes(secret), `output contains ${secret}: ${all}`);
};

test("DEPLOY-1 the check applies only to Vercel preview and production; elsewhere it says so and blocks nothing", () => {
  for (const env of [{}, { VERCEL_ENV: "development" }, { NODE_ENV: "production" }]) {
    const r = checkTargets(env);
    assert.equal(r.enforced, false); assert.deepEqual(r.problems, []);
  }
  const unknown = checkTargets({ ...good, VERCEL_ENV: undefined });
  assert.ok(unknown.enforced && unknown.problems.some((p) => /VERCEL_ENV is missing/.test(p)), "on Vercel without VERCEL_ENV: fail closed");
});

test("DEPLOY-2 a correct preview passes, and the report names logins, databases and endpoint matches only, never a password or host", () => {
  const r = checkTargets(good);
  assert.deepEqual(r.problems, []);
  assert.ok(r.facts.some((f) => /DATABASE_URL: login tend_runtime, database tend_preview, Neon endpoint matches TEND_EXPECT_NEON_ENDPOINT, pooled/.test(f)), r.facts.join(" | "));
  assert.ok(r.facts.some((f) => /DATABASE_MIGRATE_URL: login neondb_owner, .* direct/.test(f)));
  leaksNothing([...r.facts, ...r.problems]);
});

test("DEPLOY-3 every target is required on a preview, and each mismatch is blocking and named", () => {
  for (const k of ["TEND_EXPECT_DB", "TEND_EXPECT_NEON_ENDPOINT", "TEND_EXPECT_RUNTIME_USER", "TEND_EXPECT_MIGRATE_USER", "TEND_PRODUCTION_NEON_ENDPOINT", "DATABASE_URL", "DATABASE_MIGRATE_URL"]) {
    const r = checkTargets({ ...good, [k]: undefined });
    assert.ok(r.problems.some((p) => p.includes(k)), `${k} missing: ${r.problems.join(" | ")}`);
  }
  const cases: [Record<string, string>, RegExp][] = [
    [{ DATABASE_URL: neon("neondb_owner", PW_RT, EP, true) }, /DATABASE_URL logs in as "neondb_owner", expected the runtime login "tend_runtime"/],
    [{ DATABASE_MIGRATE_URL: neon("tend_runtime", PW_OWN, EP, false) }, /DATABASE_MIGRATE_URL logs in as "tend_runtime", expected the owner login/],
    [{ DATABASE_URL: neon("tend_runtime", PW_RT, EP, true, "neondb") }, /DATABASE_URL targets database "neondb", expected "tend_preview"/],
    [{ DATABASE_MIGRATE_URL: neon("neondb_owner", PW_OWN, "ep-other-branch-q1w2e3", false) }, /DATABASE_MIGRATE_URL is not on TEND_EXPECT_NEON_ENDPOINT/],
    [{ DATABASE_URL: neon("tend_runtime", "", EP, true) }, /DATABASE_URL has no password in it/],
    [{ DATABASE_URL: "[SENSITIVE]" }, /DATABASE_URL holds a placeholder/],
    [{ DATABASE_URL: `postgresql://tend_runtime:${PW_RT}@db.example.com/tend_preview?sslmode=require` }, /DATABASE_URL is not a Neon host/],
    [{ DATABASE_URL: neon("tend_runtime", PW_RT, EP, true).replace("?sslmode=require", "") }, /DATABASE_URL has no sslmode=require/],
    [{ TEND_EXPECT_RUNTIME_USER: "neondb_owner" }, /must be different logins/],
  ];
  for (const [change, want] of cases) {
    const r = checkTargets({ ...good, ...change });
    assert.ok(r.problems.some((p) => want.test(p)), `${want}: ${r.problems.join(" | ")}`);
    leaksNothing([...r.facts, ...r.problems]);
  }
});

test("DEPLOY-4 a preview can never reach production: not by its URLs, not by a declared target, not by any other variable", () => {
  const onProd = checkTargets({ ...good, DATABASE_URL: neon("tend_runtime", PW_RT, PROD, true) });
  assert.ok(onProd.problems.some((p) => /DATABASE_URL is on the PRODUCTION Neon endpoint/.test(p)), onProd.problems.join(" | "));
  const declared = checkTargets({ ...good, TEND_EXPECT_NEON_ENDPOINT: PROD, DATABASE_URL: neon("tend_runtime", PW_RT, PROD, true), DATABASE_MIGRATE_URL: neon("neondb_owner", PW_OWN, PROD, false) });
  assert.ok(declared.problems.some((p) => /TEND_EXPECT_NEON_ENDPOINT is the production endpoint/.test(p)));
  // an integration's variables next to ours (Neon's integration adds these), pointing at production
  const leak = checkTargets({ ...good, POSTGRES_URL: neon("neondb_owner", "x".repeat(20), PROD, true, "neondb"), PGHOST: `${PROD}.eu-central-1.aws.neon.tech` });
  assert.ok(leak.problems.some((p) => /^POSTGRES_URL refers to the production Neon endpoint/.test(p)));
  assert.ok(leak.problems.some((p) => /^PGHOST refers to the production Neon endpoint/.test(p)));
  leaksNothing([...leak.facts, ...leak.problems]);
  assert.ok(checkTargets(good).facts.some((f) => /production endpoint referenced by no variable/.test(f)));
  // production itself: its own endpoint is the expected one, and the rule is consistent
  const prod = { ...good, VERCEL_ENV: "production", DATABASE_URL: neon("tend_runtime", PW_RT, PROD, true), DATABASE_MIGRATE_URL: neon("neondb_owner", PW_OWN, PROD, false), TEND_EXPECT_NEON_ENDPOINT: PROD };
  assert.deepEqual(checkTargets(prod).problems, []);
  assert.ok(checkTargets({ ...prod, TEND_EXPECT_NEON_ENDPOINT: EP }).problems.some((p) => /differs from TEND_PRODUCTION_NEON_ENDPOINT/.test(p)));
});

test("DEPLOY-5 the release's schema version is the migration count", () => {
  assert.equal(SCHEMA_VERSION, MIGRATIONS.length);
});

test("DEPLOY-6 server start on a preview with a wrong target is refused before any connection is made", async () => {
  const g = globalThis as { __tendDb?: Promise<unknown> };
  const keys = Object.keys(good).concat(["POSTGRES_URL", "TEND_DATA_DIR"]);
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  // Port 1 on loopback: a connection attempt would fail with ECONNREFUSED, so the refusal message proves nothing connected.
  Object.assign(process.env, good, { DATABASE_URL: neon("tend_runtime", PW_RT, PROD, true), TEND_DATA_DIR: mkdtempSync(path.join(tmpdir(), "tend-deploy-")) });
  g.__tendDb = undefined;
  try {
    const e = await getDb().then(() => undefined, (x: Error) => x);
    assert.match(String(e?.message), /^deployment check: .*DATABASE_URL is on the PRODUCTION Neon endpoint.*Nothing was changed in the database\.$/);
    leaksNothing([String(e?.message)]);
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    g.__tendDb = undefined;
  }
});

test("DEPLOY-7 the build step: exit 0 where it does not apply, exit 1 with named problems (and no connection) when a target is wrong", async () => {
  const out: string[] = [];
  assert.equal(await runDeployCheck({}, (l: string) => out.push(l)), 0);
  out.length = 0;
  assert.equal(await runDeployCheck({ ...good, DATABASE_URL: neon("tend_runtime", PW_RT, PROD, true) }, (l: string) => out.push(l)), 1);
  assert.ok(out.some((l) => /BLOCKING DATABASE_URL is on the PRODUCTION Neon endpoint/.test(l)), out.join("\n"));
  assert.ok(out.some((l) => /database checks not run/.test(l)));
  assert.ok(out.some((l) => /stopping before deployment\. Nothing was written/.test(l)));
  leaksNothing(out);
});

// ---- real PostgreSQL --------------------------------------------------------------------------------------------------------------

const URL_ = process.env.TEND_TEST_DATABASE_URL ?? "";
const ROLE_PW = (() => { try { return decodeURIComponent(new URL(URL_).password).replace(/'/g, "''"); } catch { return ""; } })() || "tend-test-login";
const skip = URL_ ? false : "set TEND_TEST_DATABASE_URL (or run `npm run test:postgres`) to test against real PostgreSQL";

/** The probes' contract: one READ ONLY transaction, rolled back. */
async function readOnly<T>(url: string, fn: (all: (sql: string) => Promise<Record<string, unknown>[]>) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try { await c.query("BEGIN TRANSACTION READ ONLY"); return await fn(async (sql) => (await c.query(sql)).rows); }
  finally { await c.query("ROLLBACK").catch(() => {}); await c.end(); }
}

test("DEPLOY-PG probes on real PostgreSQL: a clean runtime login passes, every escalation is caught, pending migrations need approval, nothing is written", { skip }, async () => {
  const host = new URL(URL_).hostname;
  if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(host)) throw new Error("TEND_TEST_DATABASE_URL must point at this machine");
  const admin = new pg.Client({ connectionString: URL_ });
  const tag = randomBytes(4).toString("hex"), name = `tend_dc_${tag}`, owner = `tend_dco_${tag}`, login = `tend_dcr_${tag}`, bypass = `tend_dcb_${tag}`;
  const urlFor = (user: string) => { const u = new URL(URL_); u.username = user; u.password = ROLE_PW; u.pathname = `/${name}`; return u.toString(); };
  const targets = { db: name, runtimeUser: login, migrateUser: owner };
  let ownerDb: Awaited<ReturnType<typeof postgres>> | undefined;
  try {
    await admin.connect();
    await admin.query(`CREATE ROLE ${owner} LOGIN PASSWORD '${ROLE_PW}' NOSUPERUSER CREATEDB CREATEROLE NOBYPASSRLS`); // like neondb_owner
    await admin.query(`CREATE DATABASE ${name} OWNER ${owner}`);
    await admin.query(`CREATE ROLE ${login} LOGIN PASSWORD '${ROLE_PW}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
    await admin.query(`GRANT CONNECT ON DATABASE ${name} TO ${login}`);
    const inDb = new pg.Client({ connectionString: (() => { const u = new URL(URL_); u.pathname = `/${name}`; return u.toString(); })() });
    try {
      await inDb.connect();
      await inDb.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC"); // PostgreSQL 15+ and Neon default; older test servers need it said
    } finally { await inDb.end().catch(() => {}); }

    // 1. empty database: runtime clean; owner sees version 0 and 26 pending, refused without approval, accepted with it
    const rt0 = await readOnly(urlFor(login), (all) => probeRuntime(all, targets));
    assert.deepEqual(rt0.problems, [], rt0.facts.join(" | "));
    assert.ok(rt0.facts[0].includes("access to tend_context_keys n/a (no schema yet)"));
    const ow0 = await readOnly(urlFor(owner), (all) => probeOwner(all, targets));
    assert.equal(ow0.pending, MIGRATIONS.length);
    assert.ok(ow0.problems.some((p) => new RegExp(`^${MIGRATIONS.length} migration\\(s\\) would run .* set TEND_ALLOW_MIGRATIONS=1`).test(p)), ow0.problems.join(" | "));
    const ok0 = await readOnly(urlFor(owner), (all) => probeOwner(all, targets, { allowMigrations: true }));
    assert.deepEqual(ok0.problems, []);
    assert.ok(ok0.facts.some((f) => new RegExp(`owner rights: owns database true \\(owner ${owner}\\), CREATE in public true .* may grant USAGE on public true, languages plpgsql true / sql true, built-ins all executable, PostgreSQL \\d+, conflicting objects none`).test(f)), ok0.facts.join(" | "));
    assert.equal((await admin.query(`SELECT 1 FROM pg_database WHERE datname = '${name}'`)).rowCount, 1);
    const tables = async () => { const c = new pg.Client({ connectionString: urlFor(owner) }); await c.connect(); try { return (await c.query("SELECT count(*)::int AS n FROM pg_class WHERE relnamespace = 'public'::regnamespace")).rows[0].n; } finally { await c.end(); } };
    assert.equal(await tables(), 0, "the probes created nothing");

    // 2. the probe connection really is read-only: a write through the same `all` is refused by PostgreSQL
    await assert.rejects(readOnly(urlFor(owner), (all) => all("CREATE TABLE should_not_exist (i int)")), /read-only transaction/);
    // and the server's own wrapper (db.ts: tx + SET TRANSACTION READ ONLY after the transaction's SET LOCALs) is read-only too
    ownerDb = await postgres(urlFor(owner));
    await assert.rejects(ownerDb.tx(async (q) => { await q.exec("SET TRANSACTION READ ONLY"); await q.exec("CREATE TABLE should_not_exist (i int)"); }), /read-only transaction/);
    assert.equal(await tables(), 0);

    // 3. migrated and granted as start-up does: version 26, nothing pending, owner owns, runtime still clean and without the keys
    await migrate(ownerDb);
    await ownerDb.exec(runtimeGrantsSql(login));
    await ownerDb.close();
    ownerDb = undefined;
    const ow1 = await readOnly(urlFor(owner), (all) => probeOwner(all, targets));
    assert.deepEqual(ow1.problems, []); assert.equal(ow1.version, MIGRATIONS.length); assert.equal(ow1.pending, 0);
    const rt1 = await readOnly(urlFor(login), (all) => probeRuntime(all, targets));
    assert.deepEqual(rt1.problems, [], rt1.facts.join(" | "));
    assert.ok(rt1.facts.some((f) => f.includes("access to tend_context_keys false")), rt1.facts.join(" | "));

    // 3b. schema, rights and isolation probes on the migrated database, with a context key installed as start-up does
    const ctxKey = Buffer.from(randomBytes(36).toString("base64url"), "utf8");
    const kid = createHash("sha256").update(ctxKey).digest("hex").slice(0, 16);
    const sign = (ws: string, sys: string, nonce: string) => ({ kid, mac: createHash("sha256").update(Buffer.concat([ctxKey, createHash("sha256").update(`${ws}|${sys}|${nonce}`, "utf8").digest()])).digest("hex") });
    const asOwnerDb = async (sql: string, ...p: unknown[]) => { const c = new pg.Client({ connectionString: urlFor(owner) }); await c.connect(); try { await c.query(sql, p); } finally { await c.end(); } };
    const sch = await readOnly(urlFor(owner), (all) => probeOwner(all, targets, { contextKid: kid }));
    assert.ok(sch.facts.some((f) => new RegExp(`schema: \\d+ tables, all owned by ${owner} true, RLS on 18/18 tenant tables, 18 policies \\(all TEND's tenant rule true\\), context keys 0, this deployment's key installed false`).test(f)), sch.facts.join(" | "));
    await asOwnerDb("INSERT INTO tend_context_keys (kid, secret, created_at) VALUES ($1, $2, 0)", kid, ctxKey);
    assert.ok((await readOnly(urlFor(owner), (all) => probeOwner(all, targets, { contextKid: kid }))).facts.some((f) => /context keys 1, this deployment's key installed true/.test(f)));
    const rights = await readOnly(urlFor(login), (all) => probeRuntime(all, targets));
    assert.deepEqual(rights.problems, []);
    assert.ok(rights.facts.some((f) => /runtime rights: SELECT\+INSERT on the 18 tenant tables yes, may change audit log no, may write schema_migrations false/.test(f)), rights.facts.join(" | "));
    const iso = await readOnly(urlFor(login), (all) => probeIsolation(all, sign));
    assert.deepEqual(iso.problems, [], iso.facts.join(" | "));
    assert.match(iso.facts[0], /unsigned context refused true, replayed signature refused true, correctly signed context accepted true \(workspace only, no system rights true\)/);
    // a key that is not this deployment's: the correctly signed context is refused, and that is reported
    const wrongSign = (ws: string, sys: string, nonce: string) => ({ ...sign(ws, sys, nonce), mac: "0".repeat(64) });
    assert.ok((await readOnly(urlFor(login), (all) => probeIsolation(all, wrongSign))).problems.some((p) => /signed with this deployment's TEND_CONTEXT_KEY was refused/.test(p)));
    // no key installed: unsigned contexts are accepted, and that is reported
    await asOwnerDb("DELETE FROM tend_context_keys");
    assert.ok((await readOnly(urlFor(login), (all) => probeIsolation(all, sign))).problems.some((p) => /an unsigned tenant context was accepted/.test(p)));
    // an audit table the runtime may rewrite, and a policy that is not TEND's rule
    await asOwnerDb(`GRANT UPDATE ON events TO ${login}`);
    assert.ok((await readOnly(urlFor(login), (all) => probeRuntime(all, targets))).problems.some((p) => /may change, delete or truncate the audit log tables events/.test(p)));
    await asOwnerDb(`REVOKE UPDATE ON events FROM ${login}`);
    await asOwnerDb("CREATE POLICY open ON agents USING (true)");
    assert.ok((await readOnly(urlFor(owner), (all) => probeOwner(all, targets))).problems.some((p) => /policies that are not TEND's tenant rule: agents\.open/.test(p)));
    await asOwnerDb("DROP POLICY open ON agents");
    await asOwnerDb("ALTER TABLE invitations DISABLE ROW LEVEL SECURITY");
    assert.ok((await readOnly(urlFor(owner), (all) => probeOwner(all, targets))).problems.some((p) => /row-level security is off on: invitations/.test(p)));
    await asOwnerDb("ALTER TABLE invitations ENABLE ROW LEVEL SECURITY");

    // 4. each escalation of the runtime login is caught (and undone after)
    const caught = async (grant: string, revoke: string, want: RegExp) => {
      await admin.query(grant);
      try { const r = await readOnly(urlFor(login), (all) => probeRuntime(all, targets)); assert.ok(r.problems.some((p) => want.test(p)), `${grant}: ${r.problems.join(" | ")}`); }
      finally { await admin.query(revoke); }
    };
    await caught(`ALTER ROLE ${login} BYPASSRLS`, `ALTER ROLE ${login} NOBYPASSRLS`, /has BYPASSRLS/);
    await caught(`ALTER ROLE ${login} CREATEDB`, `ALTER ROLE ${login} NOCREATEDB`, /has CREATEDB/);
    await caught(`ALTER ROLE ${login} CREATEROLE`, `ALTER ROLE ${login} NOCREATEROLE`, /has CREATEROLE/);
    await admin.query(`CREATE ROLE ${bypass} NOLOGIN BYPASSRLS`);
    await caught(`GRANT ${bypass} TO ${login}`, `REVOKE ${bypass} FROM ${login}`, new RegExp(`member of privileged role\\(s\\) ${bypass}`));
    await caught(`GRANT ${owner} TO ${login}`, `REVOKE ${owner} FROM ${login}`, /owns TEND's tables, or is a member of their owner/);
    const asOwner = async (sql: string) => { const c = new pg.Client({ connectionString: urlFor(owner) }); await c.connect(); try { await c.query(sql); } finally { await c.end(); } };
    await asOwner(`GRANT SELECT ON tend_context_keys TO ${login}`);
    try { const r = await readOnly(urlFor(login), (all) => probeRuntime(all, targets)); assert.ok(r.problems.some((p) => /has privileges on tend_context_keys/.test(p)), r.problems.join(" | ")); }
    finally { await asOwner(`REVOKE ALL ON tend_context_keys FROM ${login}`); }
    await asOwner(`GRANT CREATE ON SCHEMA public TO ${login}`);
    try { const r = await readOnly(urlFor(login), (all) => probeRuntime(all, targets)); assert.ok(r.problems.some((p) => /may create objects in schema public/.test(p))); }
    finally { await asOwner(`REVOKE CREATE ON SCHEMA public FROM ${login}`); }

    // 5. wrong login or database for the declared target
    const wrong = await readOnly(urlFor(login), (all) => probeRuntime(all, { ...targets, runtimeUser: "tend_runtime", db: "other" }));
    assert.ok(wrong.problems.some((p) => /DATABASE_URL connected as ".*", expected "tend_runtime"/.test(p)));
    assert.ok(wrong.problems.some((p) => /DATABASE_URL connected to database ".*", expected "other"/.test(p)));
    const notOwner = await readOnly(urlFor(login), (all) => probeOwner(all, { ...targets, migrateUser: login }));
    assert.ok(notOwner.problems.some((p) => /does not own TEND's tables/.test(p)), notOwner.problems.join(" | "));
    leaksNothing([...rt1.facts, ...ow1.facts, ...wrong.problems]);
    for (const s of [...rt1.facts, ...ow1.facts]) assert.ok(!s.includes(ROLE_PW), "no password in the report");
  } finally {
    await ownerDb?.close().catch(() => {});
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`).catch(() => {});
    for (const r of [login, bypass, owner]) await admin.query(`DROP ROLE IF EXISTS ${r}`).catch(() => {});
    await admin.end().catch(() => {});
  }
});

test("DEPLOY-8 the build step also checks the secrets and settings the server needs, on the real values, naming them without values", async () => {
  const out: string[] = [];
  // all targets right, but no secrets at all: blocked before any connection, each missing secret named
  assert.equal(await runDeployCheck({ ...good }, (l: string) => out.push(l)), 1);
  for (const want of [/BLOCKING TEND_CONTEXT_KEY must be set/, /BLOCKING TEND_ADMIN_TOKEN must be at least 32/, /BLOCKING TEND_APP_URL must be the https/, /TEND_ALLOW_MIGRATIONS is unset/, /settings present: TEND_CONTEXT_KEY unset/, /database checks not run/])
    assert.ok(out.some((l) => want.test(l)), `${want}\n${out.join("\n")}`);
  leaksNothing(out);
  // a key that is too short, and two secrets that are the same, are blocking; the values are never printed
  out.length = 0;
  const key = "k".repeat(20), same = randomBytes(24).toString("hex");
  await runDeployCheck({ ...good, TEND_CONTEXT_KEY: key, TEND_MFA_KEY: same, TEND_ADMIN_TOKEN: same, TEND_APP_URL: "https://tend-preview.example.app", TEND_ALLOW_MIGRATIONS: "1" }, (l: string) => out.push(l));
  assert.ok(out.some((l) => /BLOCKING TEND_CONTEXT_KEY must be set, at least 32/.test(l)), out.join("\n"));
  assert.ok(out.some((l) => /BLOCKING TEND_ADMIN_TOKEN and TEND_MFA_KEY must be different secrets/.test(l)));
  assert.ok(out.some((l) => /TEND_ALLOW_MIGRATIONS is 1 \(migrations approved\)/.test(l)));
  assert.ok(!out.join("\n").includes(key) && !out.join("\n").includes(same), "no secret value in the output");
});

test("DEPLOY-9 a check-only build never deploys: it stops after the checks even when they all pass; outside Vercel it changes nothing", async () => {
  const out: string[] = [];
  // the targets fail here (no database to probe), so check-only adds nothing: still blocked by the problems
  assert.equal(await runDeployCheck({ ...good }, (l: string) => out.push(l), { checkOnly: true }), 1);
  assert.ok(!out.some((l) => /CHECK-ONLY/.test(l)));
  // not a Vercel deployment: the marker does not break local or CI builds
  out.length = 0;
  assert.equal(await runDeployCheck({}, (l: string) => out.push(l), { checkOnly: true }), 0);
});

test("DEPLOY-8b TEND_EXPERIMENTAL=1, TEND_CSP report/off and (in production) a TEND_DEMO other than 0 block the build; a preview only warns about the demo", async () => {
  const secrets = { TEND_CONTEXT_KEY: randomBytes(36).toString("base64url"), TEND_MFA_KEY: randomBytes(36).toString("base64url"), TEND_ADMIN_TOKEN: randomBytes(32).toString("hex"), TEND_APP_URL: "https://tend-preview.example.app" };
  const run = async (extra: Record<string, string>) => { const out: string[] = []; await runDeployCheck({ ...good, ...secrets, ...extra }, (l: string) => out.push(l)); return out.join("\n"); };
  const bad = await run({ TEND_DEMO: "0", TEND_EXPERIMENTAL: "1", TEND_CSP: "off" });
  assert.match(bad, /BLOCKING TEND_EXPERIMENTAL=1 must not be set/); assert.match(bad, /BLOCKING TEND_CSP must be unset/);
  assert.doesNotMatch(await run({ TEND_DEMO: "0" }), /BLOCKING TEND_(EXPERIMENTAL|CSP)/);
  assert.match(await run({ VERCEL_ENV: "production" }), /BLOCKING TEND_DEMO must be 0 in production/);
  const preview = await run({ VERCEL_ENV: "preview" });
  assert.doesNotMatch(preview, /BLOCKING TEND_DEMO/); assert.match(preview, /TEND_DEMO is not 0/);
});

test("DEPLOY-10 when every check passes: a normal build continues (exit 0); a check-only build stops (exit 1) and says nothing was deployed", async () => {
  const secrets = { TEND_CONTEXT_KEY: randomBytes(36).toString("base64url"), TEND_MFA_KEY: randomBytes(36).toString("base64url"), TEND_ADMIN_TOKEN: randomBytes(32).toString("hex"),
    TEND_APP_URL: "https://tend-preview.example.app", TEND_DEMO: "0" };
  // A database that answers the probes as a clean preview at schema 26 would (the probes' SQL is covered on real PostgreSQL by DEPLOY-PG).
  const rows: Record<string, Record<string, unknown>[]> = {
    runtime: [{ login: "tend_runtime", who: "tend_runtime", db: "tend_preview", sup: false, bypass: false, createrole: false, createdb: false, privileged: "", owns: false, createpublic: false, schema: true, keys: false, ro: "on" }],
    owner: [{ login: "neondb_owner", db: "tend_preview", ro: "on", history: true, meta: true, owns: true }],
    versions: Array.from({ length: SCHEMA_VERSION }, (_, i) => ({ version: i + 1 })),
    rights: [{ dbowner: "neondb_owner", ownsdb: true, schemaowner: "pg_database_owner", createpublic: true, usagepublic: true, grantusage: true, plpgsql: true, sqllang: true,
      nofunctions: "", version: 170000, foreigntables: "", foreignfunctions: "", existing: "agents" }],
    grants: [{ noaccess: "", auditwrite: "", historywrite: false, temp: false }],
    schema: [{ notowned: "", tables: 22, norls: "", nopolicy: "", policies: 18, keys: 1, ourkey: true }],
    policies: [{ t: "agents", n: "tenant", q: "(( SELECT tend_ctx_system() AS tend_ctx_system) OR (workspace_id = x))", w: "(( SELECT tend_ctx_system() AS tend_ctx_system) OR (workspace_id = x))" }],
    ctx: [] as Record<string, unknown>[],
  };
  const refill = () => { rows.ctx = [{ valid: false, sys: false, ws: null }, { valid: false, sys: false, ws: null }, { valid: true, sys: false, ws: "probe_ws" }]; };
  refill();
  const connect = async <T>(name: string, _url: string | undefined, fn: (all: (sql: string) => Promise<Record<string, unknown>[]>) => Promise<T>) =>
    fn(async (sql) => (/schema_migrations ORDER BY/.test(sql) ? rows.versions : /pg_get_userbyid\(d\.datdba\)/.test(sql) ? rows.rights
      : /AS noaccess/.test(sql) ? rows.grants : /AS notowned/.test(sql) ? rows.schema : /FROM pg_policies WHERE/.test(sql) ? rows.policies
      : /AS nonce/.test(sql) ? [{ nonce: "123.456" }] : /set_config/.test(sql) ? [{}] : /tend_ctx_valid\(\) AS valid/.test(sql) ? [rows.ctx.shift()!]
      : name === "DATABASE_URL" ? rows.runtime : rows.owner));
  const out: string[] = [];
  assert.equal(await runDeployCheck({ ...good, ...secrets }, (l: string) => out.push(l), { checkOnly: false, connect }), 0, out.join("\n"));
  assert.ok(out.some((l) => /Deployment check passed/.test(l)));
  out.length = 0; refill();
  assert.equal(await runDeployCheck({ ...good, ...secrets }, (l: string) => out.push(l), { checkOnly: true, connect }), 1);
  assert.ok(out.some((l) => /CHECK-ONLY build .* Nothing is deployed\./.test(l)), out.join("\n"));
  for (const v of Object.values(secrets)) if (v.length > 4) assert.ok(!out.join("\n").includes(v) || v === "0", "no secret value printed");
  // pending migrations still block, whatever the mode
  rows.versions = rows.versions.slice(0, -1);
  out.length = 0; refill();
  assert.equal(await runDeployCheck({ ...good, ...secrets }, (l: string) => out.push(l), { checkOnly: false, connect }), 1);
  assert.ok(out.some((l) => /BLOCKING 1 migration\(s\) would run \(version 26\)/.test(l)), out.join("\n"));
});

test("DEPLOY-11 the usual paste mistakes are named precisely: spaces around the database name, a slash, path or http in TEND_APP_URL", async () => {
  const spaced = checkTargets({ ...good, DATABASE_URL: neon("tend_runtime", PW_RT, EP, true, "%20%20%20%20tend_preview") });
  assert.ok(spaced.problems.some((p) => /DATABASE_URL targets database "    tend_preview", expected "tend_preview" \(the name has spaces around it/.test(p)), spaced.problems.join(" | "));
  for (const [url, want] of [["https://tend.example.app/", /ends with a slash/], ["https://tend.example.app/home", /has a path after the host/], ["http://tend.example.app", /starts with http:\/\//], [" https://tend.example.app", /spaces or a line break/]] as const) {
    const out: string[] = [];
    await runDeployCheck({ ...good, TEND_APP_URL: url }, (l: string) => out.push(l), { checkOnly: true });
    assert.ok(out.some((l) => /BLOCKING TEND_APP_URL is not exactly https:\/\/<host>: /.test(l) && want.test(l)), `${url}: ${out.join("\n")}`);
    assert.ok(!out.some((l) => l.includes("tend.example.app")), "the value is not printed");
  }
});

test("DEPLOY-12 connection failures are explained from the error code, without the driver's message (which can name the host)", () => {
  assert.match(connectReason({ code: "3D000", message: 'database "x" does not exist' }), /does not exist on this endpoint/);
  assert.match(connectReason({ code: "28P01", message: "x" }), /password authentication failed/);
  assert.match(connectReason({ code: "ENOTFOUND", message: "getaddrinfo ENOTFOUND ep-x.aws.neon.tech" }), /does not resolve/);
  assert.ok(!connectReason({ code: "XX999", message: "ep-secret-host.aws.neon.tech" }).includes("neon.tech"));
});

test("DEPLOY-13 database missing (3D000): the endpoint's own database list tells a wrong branch from a wrong name; both logins are probed", async () => {
  const list = (names: string[]) => async <T>(_n: string, url: string | undefined, fn: (all: (sql: string) => Promise<Record<string, unknown>[]>) => Promise<T>) => {
    assert.equal(new URL(url!).pathname, "/postgres", "the listing uses the postgres database of the same endpoint");
    return fn(async () => names.map((datname) => ({ datname })));
  };
  const url = neon("tend_runtime", PW_RT, EP, true, "tend_preview");
  assert.match(await missingDatabase("DATABASE_URL", url, "tend_preview", list(["neondb", "postgres"])), /has the databases "neondb", "postgres", without "tend_preview"\. So this endpoint is NOT the Neon branch/);
  assert.match(await missingDatabase("DATABASE_URL", url, "tend_preview", list(["Tend_Preview", "postgres"])), /"Tend_Preview" \(12 characters\), which differs .* in case or invisible characters/);
  assert.match(await missingDatabase("DATABASE_URL", url, "tend_preview", list(["tend_preview\u200b", "postgres"])), /in case or invisible characters/);
  assert.match(await missingDatabase("DATABASE_URL", url, "tend_preview", list(["tend_preview", "postgres"])), /lists "tend_preview" .* refused to open it/);
  const r = await missingDatabase("DATABASE_URL", url, "tend_preview", list(["neondb"]));
  assert.ok(!r.includes(PW_RT) && !r.includes("neon.tech"), "no password or host in the message");

  // in the build step: a 3D000 on the runtime URL is explained, and the owner URL is still probed
  const secrets = { TEND_CONTEXT_KEY: randomBytes(36).toString("base64url"), TEND_MFA_KEY: randomBytes(36).toString("base64url"), TEND_ADMIN_TOKEN: randomBytes(32).toString("hex"), TEND_APP_URL: "https://tend-preview.example.app", TEND_DEMO: "0" };
  const seen: string[] = [];
  const connect = async <T>(name: string, u: string | undefined, fn: (all: (sql: string) => Promise<Record<string, unknown>[]>) => Promise<T>) => {
    seen.push(`${name}${new URL(u!).pathname}`);
    if (new URL(u!).pathname === "/postgres") return fn(async () => [{ datname: "neondb" }, { datname: "postgres" }]);
    throw Object.assign(new Error(`${name}: could not connect (3D000: ${connectReason({ code: "3D000" })})`), { code: "3D000" });
  };
  const out: string[] = [];
  assert.equal(await runDeployCheck({ ...good, ...secrets }, (l: string) => out.push(l), { checkOnly: true, connect }), 1);
  assert.deepEqual(seen, ["DATABASE_URL/tend_preview", "DATABASE_URL/postgres", "DATABASE_MIGRATE_URL/tend_preview", "DATABASE_MIGRATE_URL/postgres"]);
  assert.ok(out.some((l) => /BLOCKING DATABASE_MIGRATE_URL: the endpoint in this URL has the databases "neondb", "postgres"/.test(l)), out.join("\n"));
  leaksNothing(out);
});

test("DEPLOY-14 the owner probe's lists are exactly what migrations 1–26 create and call", () => {
  const all = MIGRATIONS.join("\n");
  const uniq = (re: RegExp) => [...new Set([...all.matchAll(re)].map((m) => m[1].toLowerCase()))].sort();
  assert.deepEqual([...TEND_TABLES].sort(), uniq(/CREATE TABLE (?:IF NOT EXISTS )?(\w+)/gi));
  assert.deepEqual([...TEND_FUNCTIONS].sort(), uniq(/CREATE (?:OR REPLACE )?FUNCTION (?:public\.)?(\w+)/gi));
  assert.deepEqual(uniq(/LANGUAGE (\w+)/gi), ["plpgsql", "sql"], "a new function language must be added to the owner probe");
  for (const f of ["sha256(", "convert_to(", "encode(", "current_setting("]) assert.ok(all.includes(f) && BUILTINS.some((b) => b.includes(f)), f);
});

test("DEPLOY-PG-OWNER a database the owner does not own, no CREATE in public, and objects of another role are all caught before migrating", { skip }, async () => {
  const admin = new pg.Client({ connectionString: URL_ });
  const tag = randomBytes(4).toString("hex"), name = `tend_dco2_${tag}`, owner = `tend_dco2o_${tag}`, other = `tend_dco2x_${tag}`;
  const superName = decodeURIComponent(new URL(URL_).username); // "tend_test" locally, "postgres" in CI
  const urlFor = (user: string) => { const u = new URL(URL_); u.username = user; u.password = ROLE_PW; u.pathname = `/${name}`; return u.toString(); };
  const asSuper = async (sql: string) => { const u = new URL(URL_); u.pathname = `/${name}`; const c = new pg.Client({ connectionString: u.toString() }); await c.connect(); try { await c.query(sql); } finally { await c.end(); } };
  try {
    await admin.connect();
    await admin.query(`CREATE ROLE ${owner} LOGIN PASSWORD '${ROLE_PW}' NOSUPERUSER CREATEDB CREATEROLE NOBYPASSRLS`);
    await admin.query(`CREATE ROLE ${other} NOLOGIN`);
    await admin.query(`CREATE DATABASE ${name}`); // owned by the test superuser, not by the migration login
    await asSuper("REVOKE CREATE ON SCHEMA public FROM PUBLIC");
    const r1 = await readOnly(urlFor(owner), (all) => probeOwner(all, { db: name, migrateUser: owner }, { allowMigrations: true }));
    assert.ok(r1.problems.some((p) => new RegExp(`${owner} does not own database ${name} \\(its owner is ${superName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\)`).test(p)), r1.problems.join(" | "));
    assert.ok(r1.problems.some((p) => /may not CREATE in schema public/.test(p)));
    assert.ok(r1.problems.some((p) => /may not grant USAGE on schema public/.test(p)));
    // the owner owns the database now, but another role's table and function sit where the migrations will create theirs
    await admin.query(`ALTER DATABASE ${name} OWNER TO ${owner}`);
    await asSuper(`CREATE TABLE public.agents (id text); ALTER TABLE public.agents OWNER TO ${other}; CREATE FUNCTION public.tend_ctx_valid() RETURNS boolean LANGUAGE sql AS 'SELECT true'; ALTER FUNCTION public.tend_ctx_valid() OWNER TO ${other}`);
    const r2 = await readOnly(urlFor(owner), (all) => probeOwner(all, { db: name, migrateUser: owner }, { allowMigrations: true }));
    assert.ok(!r2.problems.some((p) => /does not own database|may not CREATE/.test(p)), r2.problems.join(" | "));
    assert.ok(r2.problems.some((p) => /schema public already has agents, owned by another role/.test(p)), r2.problems.join(" | "));
    assert.ok(r2.problems.some((p) => /function\(s\) tend_ctx_valid owned by another role/.test(p)));
    assert.ok(r2.problems.some((p) => /no migration history but already holds agents/.test(p)));
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`).catch(() => {});
    for (const r of [other, owner]) await admin.query(`DROP ROLE IF EXISTS ${r}`).catch(() => {});
    await admin.end().catch(() => {});
  }
});

test("DEPLOY-15 the check-only marker is uploaded to Vercel: .vercelignore (an allowlist) lets DEPLOY_CHECK_ONLY through", () => {
  // Vercel removes every file .vercelignore excludes BEFORE the build; a marker removed there is never seen by the check, and a check-only
  // build deploys. This happened once (dpl_AiCtagLpFAqUZEVdfbfVRozayeE6): the rules below are read the way Vercel applies them.
  const root = path.join(import.meta.dirname, "..", "..");
  const rules = readFileSync(path.join(root, ".vercelignore"), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  let excluded = false;
  for (const r of rules) {
    const neg = r.startsWith("!"), pat = neg ? r.slice(1) : r;
    if (pat === "/*" || pat === "*" || pat === "/DEPLOY_CHECK_ONLY" || pat === "DEPLOY_CHECK_ONLY" || pat === "**/DEPLOY_CHECK_ONLY") excluded = !neg;
  }
  assert.equal(excluded, false, ".vercelignore removes DEPLOY_CHECK_ONLY before the build");
  assert.equal(CHECK_ONLY_MARKER.pathname, path.join(root, "DEPLOY_CHECK_ONLY"), "the check looks for the marker at the repository root");
});

test("DEPLOY-16 the probe's tenant and audit tables are the server's (RLS_TABLES) and exist in the migrations", () => {
  assert.deepEqual([...CHECK_RLS_TABLES].sort(), [...RLS_TABLES].sort());
  for (const t of AUDIT_TABLES) assert.ok(TEND_TABLES.includes(t), t);
});

test("DEPLOY-17 a database still on an old schema: the schema checks that need the new tables are skipped, pending migrations are still reported, the isolation probe waits for the migrations", async () => {
  const secrets = { TEND_CONTEXT_KEY: randomBytes(36).toString("base64url"), TEND_MFA_KEY: randomBytes(36).toString("base64url"), TEND_ADMIN_TOKEN: randomBytes(32).toString("hex"),
    TEND_APP_URL: "https://tend-preview.example.app", TEND_DEMO: "0" };
  const rows = {
    runtime: [{ login: "tend_runtime", who: "tend_runtime", db: "tend_preview", sup: false, bypass: false, createrole: false, createdb: false, privileged: "", owns: false, createpublic: false, schema: true, keys: null, ro: "on" }],
    owner: [{ login: "neondb_owner", db: "tend_preview", ro: "on", history: true, meta: true, owns: true }],
    rights: [{ dbowner: "neondb_owner", ownsdb: true, schemaowner: "pg_database_owner", createpublic: true, usagepublic: true, grantusage: true, plpgsql: true, sqllang: true,
      nofunctions: "", version: 170000, foreigntables: "", foreignfunctions: "", existing: "agents" }],
    grants: [{ noaccess: "agents", auditwrite: "", historywrite: false, temp: false }],
  };
  // Like the real database at migration 15: the post-migration queries (tend_context_keys, policies) would fail there, so they throw here.
  const connect = async <T>(name: string, _url: string | undefined, fn: (all: (sql: string) => Promise<Record<string, unknown>[]>) => Promise<T>) =>
    fn(async (sql) => {
      if (/FROM tend_context_keys|AS notowned|FROM pg_policies WHERE|tend_ctx_valid\(\) AS/.test(sql)) throw Object.assign(new Error("relation does not exist"), { code: "42P01" });
      return /schema_migrations ORDER BY/.test(sql) ? Array.from({ length: 15 }, (_, i) => ({ version: i + 1 })) : /pg_get_userbyid\(d\.datdba\)/.test(sql) ? rows.rights
        : /AS noaccess/.test(sql) ? rows.grants : name === "DATABASE_URL" ? rows.runtime : rows.owner;
    });
  const out: string[] = [];
  // approved: passes, says what it skipped and why, and does not try the isolation probe
  assert.equal(await runDeployCheck({ ...good, ...secrets, TEND_ALLOW_MIGRATIONS: "1" }, (l: string) => out.push(l), { checkOnly: false, connect }), 0, out.join("\n"));
  assert.ok(out.some((l) => /schema checks \(context keys, RLS, policies\) not run: 11 pending migration/.test(l)), out.join("\n"));
  assert.ok(out.some((l) => /tenant isolation probe not run: 11 migration\(s\) pending/.test(l)), out.join("\n"));
  assert.ok(out.some((l) => /schema version 15, release expects 26, pending migrations 11 \(approved/.test(l)), out.join("\n"));
  assert.ok(out.some((l) => /^Deployment check passed \(read-only; nothing was written; post-migration checks deferred to start-up: 11 pending\)\.$/.test(l)), out.join("\n"));
  assert.ok(!out.some((l) => /remove the approval/.test(l)), "the approval is in use: no warning");
  // not approved: still blocked, naming the pending migrations
  out.length = 0;
  assert.equal(await runDeployCheck({ ...good, ...secrets }, (l: string) => out.push(l), { checkOnly: false, connect }), 1);
  assert.ok(out.some((l) => /BLOCKING 11 migration\(s\) would run \(versions 16–26\) and this deployment has no approval/.test(l)), out.join("\n"));
  assert.ok(!out.some((l) => /relation|42P01|probe failed/.test(l)), out.join("\n"));
});

test("DEPLOY-PG-OLD probeOwner on a real database at migration 15 does not fail: pending migrations are reported (blocking without approval), and once migrated every schema check runs, a disabled RLS included", { skip }, async () => {
  const host = new URL(URL_).hostname;
  if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(host)) throw new Error("TEND_TEST_DATABASE_URL must point at this machine");
  const admin = new pg.Client({ connectionString: URL_ });
  const tag = randomBytes(4).toString("hex"), name = `tend_do_${tag}`, owner = `tend_doo_${tag}`, login = `tend_dor_${tag}`;
  const urlFor = (user: string) => { const u = new URL(URL_); u.username = user; u.password = ROLE_PW; u.pathname = `/${name}`; return u.toString(); };
  const targets = { db: name, runtimeUser: login, migrateUser: owner };
  const asOwner = async (sql: string, ...p: unknown[]) => { const c = new pg.Client({ connectionString: urlFor(owner) }); await c.connect(); try { await c.query(sql, p); } finally { await c.end(); } };
  try {
    await admin.connect();
    await admin.query(`CREATE ROLE ${owner} LOGIN PASSWORD '${ROLE_PW}' NOSUPERUSER CREATEDB CREATEROLE NOBYPASSRLS`);
    await admin.query(`CREATE DATABASE ${name} OWNER ${owner}`);
    await admin.query(`CREATE ROLE ${login} LOGIN PASSWORD '${ROLE_PW}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
    await admin.query(`GRANT CONNECT ON DATABASE ${name} TO ${login}`);
    const inDb = new pg.Client({ connectionString: urlFor(owner) });
    await inDb.connect();
    try { // the schema production has today: migrations 1-15, as the old release applied them
      await inDb.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC");
      await inDb.query("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at BIGINT NOT NULL)");
      for (const [i, sql] of MIGRATIONS.slice(0, 15).entries()) { await inDb.query(sql); await inDb.query("INSERT INTO schema_migrations VALUES ($1, 0)", [i + 1]); }
    } finally { await inDb.end(); }
    const left = MIGRATIONS.length - 15;
    const refused = await readOnly(urlFor(owner), (all) => probeOwner(all, targets));
    assert.equal(refused.version, 15); assert.equal(refused.pending, left);
    assert.ok(refused.problems.some((p) => new RegExp(`^${left} migration\\(s\\) would run \\(versions 16–26\\) and this deployment has no approval`).test(p)), refused.problems.join(" | "));
    const approved = await readOnly(urlFor(owner), (all) => probeOwner(all, targets, { allowMigrations: true }));
    assert.deepEqual(approved.problems, [], approved.facts.join(" | "));
    assert.equal(approved.pending, left);
    assert.ok(approved.facts.some((f) => /schema checks .* not run: 11 pending migration/.test(f)), approved.facts.join(" | "));
    assert.ok(!approved.facts.some((f) => /^schema: /.test(f)), "no post-migration facts on an old schema");
    const rt = await readOnly(urlFor(login), (all) => probeRuntime(all, targets));
    assert.deepEqual(rt.problems, [], rt.facts.join(" | "));
    // after the migrations every schema check is back, and a table with RLS off is still caught
    const ownerDb = await postgres(urlFor(owner));
    try { await migrate(ownerDb); await ownerDb.exec(runtimeGrantsSql(login)); } finally { await ownerDb.close(); }
    const done = await readOnly(urlFor(owner), (all) => probeOwner(all, targets));
    assert.deepEqual(done.problems, []); assert.equal(done.pending, 0);
    assert.ok(done.facts.some((f) => /^schema: \d+ tables, all owned by .* RLS on 18\/18 tenant tables, 18 policies/.test(f)), done.facts.join(" | "));
    await asOwner("ALTER TABLE agents DISABLE ROW LEVEL SECURITY");
    assert.ok((await readOnly(urlFor(owner), (all) => probeOwner(all, targets))).problems.some((p) => /row-level security is off on: agents/.test(p)));
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`).catch(() => {});
    for (const r of [login, owner]) await admin.query(`DROP ROLE IF EXISTS ${r}`).catch(() => {});
    await admin.end().catch(() => {});
  }
});

test("DEPLOY-18 TEND_ALLOW_MIGRATIONS=1 with nothing pending is a warning (the approval was left on), and says nothing about deferral", async () => {
  const secrets = { TEND_CONTEXT_KEY: randomBytes(36).toString("base64url"), TEND_MFA_KEY: randomBytes(36).toString("base64url"), TEND_ADMIN_TOKEN: randomBytes(32).toString("hex"),
    TEND_APP_URL: "https://tend-preview.example.app", TEND_DEMO: "0" };
  const rows: Record<string, Record<string, unknown>[]> = {
    runtime: [{ login: "tend_runtime", who: "tend_runtime", db: "tend_preview", sup: false, bypass: false, createrole: false, createdb: false, privileged: "", owns: false, createpublic: false, schema: true, keys: false, ro: "on" }],
    owner: [{ login: "neondb_owner", db: "tend_preview", ro: "on", history: true, meta: true, owns: true }],
    versions: Array.from({ length: SCHEMA_VERSION }, (_, i) => ({ version: i + 1 })),
    rights: [{ dbowner: "neondb_owner", ownsdb: true, schemaowner: "pg_database_owner", createpublic: true, usagepublic: true, grantusage: true, plpgsql: true, sqllang: true,
      nofunctions: "", version: 170000, foreigntables: "", foreignfunctions: "", existing: "agents" }],
    grants: [{ noaccess: "", auditwrite: "", historywrite: false, temp: false }],
    schema: [{ notowned: "", tables: 22, norls: "", nopolicy: "", policies: 18, keys: 1, ourkey: true }],
    policies: [{ t: "agents", n: "tenant", q: "(( SELECT tend_ctx_system() AS tend_ctx_system) OR (workspace_id = x))", w: "(( SELECT tend_ctx_system() AS tend_ctx_system) OR (workspace_id = x))" }],
  };
  let ctx: Record<string, unknown>[] = [];
  const refill = () => { ctx = [{ valid: false, sys: false, ws: null }, { valid: false, sys: false, ws: null }, { valid: true, sys: false, ws: "probe_ws" }]; };
  const connect = async <T>(name: string, _url: string | undefined, fn: (all: (sql: string) => Promise<Record<string, unknown>[]>) => Promise<T>) =>
    fn(async (sql) => (/schema_migrations ORDER BY/.test(sql) ? rows.versions : /pg_get_userbyid\(d\.datdba\)/.test(sql) ? rows.rights
      : /AS noaccess/.test(sql) ? rows.grants : /AS notowned/.test(sql) ? rows.schema : /FROM pg_policies WHERE/.test(sql) ? rows.policies
      : /AS nonce/.test(sql) ? [{ nonce: "123.456" }] : /set_config/.test(sql) ? [{}] : /tend_ctx_valid\(\) AS valid/.test(sql) ? [ctx.shift()!]
      : name === "DATABASE_URL" ? rows.runtime : rows.owner));
  const out: string[] = []; refill();
  assert.equal(await runDeployCheck({ ...good, ...secrets, TEND_ALLOW_MIGRATIONS: "1" }, (l: string) => out.push(l), { checkOnly: false, connect }), 0, out.join("\n"));
  assert.ok(out.some((l) => /^  warning  TEND_ALLOW_MIGRATIONS=1 is set but no migration is pending: remove the approval/.test(l)), out.join("\n"));
  assert.ok(out.some((l) => /^Deployment check passed \(read-only; nothing was written\)\.$/.test(l)), out.join("\n"));
  out.length = 0; refill();
  assert.equal(await runDeployCheck({ ...good, ...secrets }, (l: string) => out.push(l), { checkOnly: false, connect }), 0);
  assert.ok(!out.some((l) => /remove the approval/.test(l)), "no flag, no warning");
});
