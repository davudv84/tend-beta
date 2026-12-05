// Security monitoring (src/server/security-events.ts): redaction, alert thresholds and de-duplication, events from the real code paths, and
// delivery of an alert to a webhook over real HTTP (a local receiver on this machine).
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { passwordSignIn, register } from "./accounts.ts";
import { memoryDb, type Q } from "./db.ts";
import { route, HttpError } from "./http.ts";
import { setActor } from "./db-context.ts";
import { deliverAlert, redact, securityEvent, _newInstance, _testHooks, type Alert } from "./security-events.ts";

process.env.TEND_ADMIN_TOKEN = "t".repeat(8) + "0123456789abcdefghijklmnop";
process.env.TEND_TRUSTED_PROXY = "1";
delete process.env.TEND_ACCOUNTS;
const capture = () => { const lines: Record<string, unknown>[] = []; const sent: Alert[] = []; _testHooks({ sink: (l) => lines.push(JSON.parse(l)), deliver: async (a) => { sent.push(a); } }); return { lines, sent }; };

test("MON-1 redaction: secrets are dropped, identities hashed, addresses cut to their network, agent keys masked", () => {
  const r = redact({ password: "hunter2", token: "abc", apiKey: "tend_sk_x", cookie: "c", code: "123456", email: "a@example.com", account: "u_1", client: "203.0.113.77", note: "used tend_sk_AAAAAAAAAAAAAAAA here", n: 3 });
  assert.deepEqual(Object.keys(r).sort(), ["account", "client", "email", "n", "note"]);
  assert.match(String(r.email), /^h:[0-9a-f]{8}$/);
  assert.match(String(r.account), /^h:[0-9a-f]{8}$/);
  assert.equal(r.client, "203.0.113.0/24");
  assert.equal(r.note, "used tend_sk_… here");
  assert.equal(redact({ client: "2001:db8:1:2::5" }).client, "2001:db8:1::/48");
});

test("MON-2 thresholds raise one alert per rule and key, not one per event; below the threshold nothing; windows expire", () => {
  const { lines, sent } = capture();
  const t0 = 1_000_000_000_000;
  for (let i = 0; i < 24; i++) securityEvent("signin.failed", { client: "10.0.0.1" }, t0 + i);
  assert.equal(sent.length, 0, "24 failures: under the threshold of 25");
  for (let i = 0; i < 40; i++) securityEvent("signin.failed", { client: "10.0.0.1" }, t0 + 100 + i);
  assert.deepEqual(sent.map((a) => [a.rule, a.severity]), [["auth_failures", "high"]], "exactly one alert while it goes on");
  assert.equal(lines.filter((l) => l.tend === "security").length, 64, "every event is still a log line");
  // an hour later, with the window empty, the same number of failures spread over time stays quiet
  for (let i = 0; i < 30; i++) securityEvent("signin.failed", {}, t0 + 3_600_000 + i * 20_000);
  assert.equal(sent.length, 1, "30 failures over 10 minutes never put 25 in one 5-minute window");
  // critical rules fire on the first event
  securityEvent("isolation.failed", { reason: "x" }, t0);
  securityEvent("audit.failed", { reason: "y" }, t0);
  assert.deepEqual(sent.slice(1).map((a) => a.rule), ["tenant_isolation_failure", "audit_integrity"]);
  _testHooks(null);
});

test("MON-3 the real code paths emit events: wrong passwords (per account), refused operator requests, enforcement errors", async () => {
  const { lines, sent } = capture();
  const db = await memoryDb();
  const req = () => new Request("http://tend.test/api/account/sign-in", { method: "POST", headers: { host: "tend.test", "x-forwarded-for": `10.9.${Math.floor(Math.random() * 250)}.1` } });
  await register(db, req(), { email: "mon3@example.com", password: "correct horse battery" });
  for (let i = 0; i < 10; i++) await passwordSignIn(db, req(), { email: "mon3@example.com", password: "wrong password " + i }).catch(() => {});
  const failed = lines.filter((l) => l.kind === "signin.failed");
  assert.equal(failed.length, 10);
  assert.ok(!JSON.stringify(failed).includes("mon3@example.com") && !JSON.stringify(failed).includes("wrong password"), "neither the address nor the password is logged");
  assert.ok(sent.some((a) => a.rule === "auth_failures_account"), "10 failures on one account: alert");
  const denied = route(async () => { setActor("sess_probe"); throw new HttpError(404, "agent_not_found", "No such agent."); });
  const anonymous = route(async () => { throw new HttpError(403, "bad_origin", "x"); });
  for (let i = 0; i < 40; i++) await anonymous(new Request("http://tend.test/api/v1/agents/ag_x/policy"), {});
  assert.ok(!sent.some((a) => a.rule === "repeated_denials"), "refusals before authentication are not counted (no shared counter for everyone)");
  for (let i = 0; i < 30; i++) await denied(new Request("http://tend.test/api/v1/agents/ag_abc123/policy", { headers: { "x-forwarded-for": "10.7.7.7" } }), {});
  assert.ok(sent.some((a) => a.rule === "repeated_denials"), "30 'not found' answers to one session: probing alert");
  const crash = route(async () => { throw new Error("boom"); });
  const saved = console.error; console.error = () => {};
  try { for (let i = 0; i < 3; i++) await crash(new Request("http://tend.test/api/v1/authorizations"), {}); } finally { console.error = saved; }
  assert.ok(sent.some((a) => a.rule === "enforcement_error"));
  _testHooks(null);
});

test("MON-4 delivery: an alert reaches a webhook over HTTP with only the alert in the body; a failing receiver is logged, never thrown", async () => {
  const got: { body: Record<string, unknown>; ua?: string }[] = [];
  let status = 204;
  const srv = createServer((rq, rs) => { let b = ""; rq.on("data", (c) => (b += c)); rq.on("end", () => { got.push({ body: JSON.parse(b), ua: rq.headers["user-agent"] }); rs.statusCode = status; rs.end(); }); });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}/hook`;
  const { lines } = capture();
  try {
    const alert: Alert = { rule: "audit_integrity", severity: "critical", count: 1, windowSeconds: 3600, summary: "The audit log hash chain did not verify", at: 1 };
    await deliverAlert(alert, url);
    assert.equal(got.length, 1);
    assert.equal(got[0].body.rule, "audit_integrity");
    assert.equal(got[0].body.source, "tend");
    assert.equal(got[0].ua, "TEND-alerts");
    assert.deepEqual(Object.keys(got[0].body).sort(), ["at", "count", "rule", "severity", "source", "summary", "windowSeconds"].sort().concat(got[0].body.service ? ["service"] : []).sort());
    status = 500;
    await deliverAlert(alert, url);
    assert.ok(lines.some((l) => l.kind === "alert.delivery_failed"), "a refused delivery is itself logged");
    await deliverAlert(alert, "http://127.0.0.1:1/nothing-listens").catch(() => "thrown");
  } finally { srv.close(); _testHooks(null); }
});

test("MON-8 (SF-10) two instances that share a database together cross a threshold neither crosses alone, and raise one alert", async () => {
  const { _newInstance, _settled } = await import("./security-events.ts");
  const shared = await memoryDb();
  const { sent } = capture();
  _testHooks({ sink: () => {}, deliver: async (a) => { sent.push(a); }, store: shared });
  const t0 = Math.floor(Date.now() / 900_000) * 900_000 + 1_000; // inside one 15-minute window
  const wrong = { account: "u_victim" };
  _newInstance(); // instance A
  securityEvent("mfa.failed", wrong, t0); securityEvent("mfa.failed", wrong, t0 + 1);
  await _settled();
  assert.equal(sent.length, 0, "2 of 3: under the threshold");
  _newInstance(); // instance B: its own memory knows nothing of A's two
  securityEvent("mfa.failed", wrong, t0 + 2);
  await _settled();
  assert.deepEqual(sent.map((a) => [a.rule, a.count]), [["mfa_failures", 3]], "the third, on the other instance, reaches the shared threshold");
  _newInstance(); // instance C keeps going: still one alert for the window
  for (let i = 0; i < 5; i++) securityEvent("mfa.failed", wrong, t0 + 10 + i);
  _newInstance();
  securityEvent("mfa.failed", wrong, t0 + 20);
  await _settled();
  assert.equal(sent.length, 1, "one alert, not one per instance");
  securityEvent("mfa.failed", { account: "u_other" }, t0 + 30);
  await _settled();
  assert.equal(sent.length, 1, "another account has its own counter");
  _testHooks(null);
  await shared.close();
});

test("MON-9 a failing counter store never breaks the caller: the event is logged, this process counts instead, and sign-in answers as usual", async () => {
  const { _settled } = await import("./security-events.ts");
  const { sent, lines } = capture();
  const down = async () => { throw new Error("store down"); };
  const broken = { get: down, run: down, all: down } as unknown as Q;
  _testHooks({ sink: (l) => lines.push(JSON.parse(l)), deliver: async (a) => { sent.push(a); }, store: broken });
  assert.doesNotThrow(() => securityEvent("mfa.failed", { account: "u_x" }));
  const db = await memoryDb();
  const req = () => new Request("http://tend.test/api/account/sign-in", { method: "POST", headers: { host: "tend.test", "x-forwarded-for": `10.8.${Math.floor(Math.random() * 250)}.1` } });
  await register(db, req(), { email: "mon9@example.com", password: "correct horse battery" });
  const code = async () => { try { await passwordSignIn(db, req(), { email: "mon9@example.com", password: "wrong password" }); return "ok"; } catch (e) { return (e as { code?: string }).code; } };
  const first = await code();
  assert.notEqual(first, "ok");
  for (let i = 0; i < 2; i++) await code();
  securityEvent("mfa.failed", { account: "u_x" }); securityEvent("mfa.failed", { account: "u_x" });
  await _settled();
  assert.ok(lines.some((l) => l.kind === "signin.failed"), "events are still logged");
  assert.deepEqual(sent.map((a) => a.rule), ["mfa_failures"], "with the store down this process alerts on its own count");
  assert.equal(lines.filter((l) => l.kind === "counter.fallback").length, 1, "the fallback is announced once, not per event");
  _testHooks(null);
  await db.close();
});

test("MON-10 (SF-10) one counter transaction per instance at a time; events that arrive meanwhile are added into the next one", async () => {
  const { _settled } = await import("./security-events.ts");
  const real = await memoryDb();
  let inFlight = 0, maxInFlight = 0, secSpends = 0;
  const slow = { ...real, get: async (sql: string, ...p: unknown[]) => {
    if (String(p[0]).startsWith("sec:")) secSpends++;
    maxInFlight = Math.max(maxInFlight, ++inFlight);
    await new Promise((r) => setTimeout(r, 2));
    try { return await real.get(sql, ...p); } finally { inFlight--; }
  } } as unknown as Q;
  capture(); _testHooks({ sink: () => {}, deliver: async () => {}, store: slow });
  const t0 = Math.floor(Date.now() / 900_000) * 900_000 + 1_000;
  for (let i = 0; i < 40; i++) securityEvent("mfa.failed", { account: "u_flood" }, t0 + i); // one key
  for (let i = 0; i < 40; i++) securityEvent("signin.failed", { account: `u_${i}` }, t0 + i); // many keys
  await _settled();
  assert.equal(maxInFlight, 1, "never two counter transactions at once");
  const row = await real.get<{ n: number }>("SELECT n FROM rate_limits WHERE key LIKE 'sec:mfa_failures|%'");
  assert.equal(row?.n, 40, "nothing lost");
  assert.ok(secSpends <= 44, `the 40 events of each rule took ${secSpends} spends: coalesced (about 44), not one per event (120)`);
  _testHooks(null);
  await real.close();
});

test("MON-11 (SF-10) one more alert per order of magnitude over the threshold: a small page does not hide a flood", async () => {
  const { _settled } = await import("./security-events.ts");
  const shared = await memoryDb();
  const { sent } = capture(); _testHooks({ sink: () => {}, deliver: async (a) => { sent.push(a); }, store: shared });
  const t0 = Math.floor(Date.now() / 900_000) * 900_000 + 1_000;
  let at = t0;
  const burst = async (n: number) => { for (let i = 0; i < n; i++) securityEvent("mfa.failed", { account: "u_v" }, at++); await _settled(); };
  await burst(3); assert.deepEqual(sent.map((a) => a.count), [3]);
  await burst(4); assert.equal(sent.length, 1, "7 events: same order of magnitude as the threshold, no new page");
  await burst(30); assert.deepEqual(sent.map((a) => a.count), [3, 37], "37 events: ten times the threshold, a second page");
  _newInstance();
  await burst(1); assert.equal(sent.length, 2, "another instance learns from the shared counter that the page was sent");
  _testHooks(null);
  await shared.close();
});

test("MON-12 (SF-10) critical rules (threshold 1) are counted synchronously here, with a shared store set, and raise their alert before the call returns", () => {
  const sent: Alert[] = [];
  _testHooks({ sink: () => {}, deliver: async (a) => { sent.push(a); }, store: {} as unknown as Q });
  const raised = securityEvent("audit.failed", {});
  assert.deepEqual(raised.map((a) => a.rule), ["audit_integrity"]);
  assert.deepEqual(sent.map((a) => a.rule), ["audit_integrity"], "delivery started in the same tick");
  _testHooks(null);
});

const T0 = () => Math.floor(Date.now() / 900_000) * 900_000 + 1_000;

test("MON-13 (SF-10) a throwing log sink while the store is down does not stop the queue: later events are still counted and alerted", async () => {
  const { _settled } = await import("./security-events.ts");
  const real = await memoryDb();
  let fail = true;
  const flaky = { get: (sql: string, ...p: unknown[]) => (fail ? Promise.reject(new Error("down")) : real.get(sql, ...p)), run: (sql: string, ...p: unknown[]) => real.run(sql, ...p) } as unknown as Q;
  const sent: Alert[] = [];
  _testHooks({ sink: (l) => { if (l.includes("counter.fallback")) throw new Error("sink"); }, deliver: async (a) => { sent.push(a); }, store: flaky });
  const t0 = T0();
  securityEvent("mfa.failed", { account: "u_t" }, t0);
  await _settled();
  fail = false;
  for (let i = 0; i < 3; i++) securityEvent("mfa.failed", { account: "u_t" }, t0 + 120_000 + i); // after the pause
  await _settled();
  assert.deepEqual(sent.map((a) => a.rule), ["mfa_failures"], "the shared counter still works afterwards");
  assert.equal((await real.get<{ n: number }>("SELECT n FROM rate_limits WHERE key LIKE 'sec:mfa_failures|%'"))?.n, 3);
  _testHooks(null);
  await real.close();
});

test("MON-14 (SF-10) the wait after a response has a deadline, also while events keep arriving", async () => {
  const { _settled, settleWithin } = await import("./security-events.ts");
  const real = await memoryDb();
  const slow = { get: async (sql: string, ...p: unknown[]) => { await new Promise((r) => setTimeout(r, 20)); return real.get(sql, ...p); }, run: (sql: string, ...p: unknown[]) => real.run(sql, ...p) } as unknown as Q;
  _testHooks({ sink: () => {}, deliver: async () => {}, store: slow });
  let i = 0;
  const feed = setInterval(() => securityEvent("signin.failed", { account: `u_${i++}` }), 5);
  await new Promise((r) => setTimeout(r, 30));
  const t = Date.now();
  await settleWithin(80);
  const took = Date.now() - t;
  assert.ok(took < 250, `returned after ${took} ms although events kept arriving`);
  clearInterval(feed);
  await _settled();
  _testHooks(null);
  await real.close();
});

test("MON-15 (SF-10) the queue is capped: keys beyond it are counted locally, at once", async () => {
  const { _settled } = await import("./security-events.ts");
  let release!: () => void;
  const gate = new Promise((_, rej) => { release = () => rej(new Error("released")); });
  const hung = { get: () => gate, run: () => gate } as unknown as Q;
  const sent: Alert[] = [];
  _testHooks({ sink: () => {}, deliver: async (a) => { sent.push(a); }, store: hung });
  const t0 = T0();
  for (let i = 0; i < 1100; i++) securityEvent("mfa.failed", { account: `u_fill${i}` }, t0);
  securityEvent("mfa.failed", { account: "u_over" }, t0); securityEvent("mfa.failed", { account: "u_over" }, t0);
  const raised = securityEvent("mfa.failed", { account: "u_over" }, t0);
  assert.deepEqual(raised.map((a) => a.rule), ["mfa_failures"], "past the cap the third event alerts here, without the store");
  release();
  await _settled();
  _testHooks(null);
});

test("MON-16 (SF-10) after a store failure, events skip the store for the pause and try it again after", async () => {
  const { _settled } = await import("./security-events.ts");
  let calls = 0;
  const down = async () => { calls++; throw new Error("down"); };
  _testHooks({ sink: () => {}, deliver: async () => {}, store: { get: down, run: down } as unknown as Q });
  const t0 = T0();
  securityEvent("mfa.failed", { account: "u_a" }, t0);
  await _settled();
  assert.equal(calls, 1);
  for (const a of ["u_b", "u_c", "u_d"]) securityEvent("mfa.failed", { account: a }, t0 + 1_000);
  await _settled();
  assert.equal(calls, 1, "no further store attempts during the pause");
  securityEvent("mfa.failed", { account: "u_e" }, t0 + 61_000);
  await _settled();
  assert.equal(calls, 2, "tried again after it");
  _testHooks(null);
});
