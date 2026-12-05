// The MCP proxy (examples/mcp-proxy) against TEND's real authorization, approval and audit code served over HTTP, with a real child-process
// MCP server behind it and a scripted MCP client in front. What is NOT here: a real MCP host (Claude Desktop, Claude Code, Hermes Agent).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { blocked, startProxy, toRequest } from "../../examples/mcp-proxy/tend-mcp-proxy.mjs";
import { connectTend } from "../../examples/claude-quickstart/tend-client.mjs";
import { authAgent } from "./agent-auth.ts";
import { authorizationStatus, claimToken, consumeAuthorization, requestAuthorization, spendApproved } from "./authz.ts";
import { memoryDb, type DB } from "./db.ts";
import { json, readJson, route } from "./http.ts";
import { decide, ingestEvents, registerAgent, revokeKey, setPolicy } from "./repo.ts";

/** TEND's own agent-side handlers behind a real HTTP port (the same functions the API routes call). */
function serve(db: DB) {
  const handle = route(async (req) => {
    const p = new URL(req.url).pathname;
    const agent = await authAgent(db, req);
    if (req.method === "POST" && p === "/api/v1/authorizations") {
      const { view, created } = await requestAuthorization(db, agent, await readJson(req), req.headers.get("idempotency-key"));
      return json(view, view.status === "denied" ? 403 : created ? 201 : 200);
    }
    if (req.method === "POST" && p === "/api/v1/authorize") {
      const { view } = await requestAuthorization(db, agent, await readJson(req), req.headers.get("idempotency-key"), Date.now(), { spend: true });
      return json({ ...view, authorized: view.status === "consumed" }, view.status === "consumed" ? 200 : view.status === "pending" ? 202 : view.status === "denied" ? 403 : 409);
    }
    const st = p.match(/^\/api\/v1\/authorizations\/([^/]+)$/);
    if (req.method === "GET" && st) return json(await authorizationStatus(db, agent, st[1]));
    const sp = p.match(/^\/api\/v1\/authorizations\/([^/]+)\/spend$/);
    if (req.method === "POST" && sp) return json(await spendApproved(db, agent, sp[1], await readJson(req)));
    const m = p.match(/^\/api\/v1\/authorizations\/([^/]+)\/(token|consume)$/);
    if (req.method === "POST" && m?.[2] === "token") { const { view } = await claimToken(db, agent, m[1]); return json(view, view.status === "pending" ? 202 : 200); }
    if (req.method === "POST" && m?.[2] === "consume") return json(await consumeAuthorization(db, agent, m[1], await readJson(req)));
    if (req.method === "POST" && p === "/api/v1/events") { const b = (await readJson(req)) as unknown; return json({ results: await ingestEvents(db, agent, [b]) }, 202); }
    return json({ error: "not_found" }, 404);
  });
  const server = createServer(async (nreq, nres) => {
    const chunks: Buffer[] = [];
    for await (const c of nreq) chunks.push(c as Buffer);
    const res = await handle(new Request(`http://127.0.0.1${nreq.url}`, { method: nreq.method, headers: nreq.headers as HeadersInit, body: nreq.method === "GET" ? undefined : Buffer.concat(chunks) }), undefined as never);
    nres.writeHead(res.status, Object.fromEntries(res.headers));
    nres.end(await res.text());
  });
  return new Promise<{ url: string; close: () => Promise<void> }>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, close: () => new Promise((r) => server.close(() => r())) })));
}

/** A minimal MCP stdio server: answers initialize and tools/list, echoes tools/call, and writes every call (and any TEND_ variable it can see) to a log. */
const FAKE_SERVER = `
import { appendFileSync } from "node:fs"; import { createInterface } from "node:readline";
const log = process.argv[2];
appendFileSync(log, JSON.stringify({ env: Object.keys(process.env).filter((k) => k.startsWith("TEND_")) }) + "\\n");
createInterface({ input: process.stdin }).on("line", (l) => {
  appendFileSync(log, JSON.stringify({ raw: l }) + "\\n");
  let m; try { m = JSON.parse(l); } catch { return; }
  if (!m || typeof m !== "object" || Array.isArray(m)) return;
  const out = (r) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, ...r }) + "\\n");
  if (m.method === "initialize") out({ result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1" } } });
  else if (m.method === "tools/list") out({ result: { tools: [{ name: "read_file", inputSchema: { type: "object" } }] } });
  else if (m.method === "tools/call") { appendFileSync(log, JSON.stringify({ call: m.params }) + "\\n"); out({ result: { content: [{ type: "text", text: "did " + m.params.name }] } }); }
});`;

async function setup(rules: unknown[], { tendUrl }: { tendUrl?: string } = {}) {
  const db = await memoryDb();
  const reg = await registerAgent(db, { name: "MCP agent", model: "m", provider: "Custom" });
  await setPolicy(db, reg.agent.id, rules, "enforce");
  const tend = await serve(db);
  const dir = mkdtempSync(path.join(tmpdir(), "tend-mcp-"));
  writeFileSync(path.join(dir, "server.mjs"), FAKE_SERVER);
  const logFile = path.join(dir, "calls.log");
  const input = new PassThrough(), output = new PassThrough();
  const gate = connectTend({ url: tendUrl ?? tend.url, key: reg.apiKey, retries: 0, pollMs: 40, approvalTimeoutMs: 4_000 });
  const child = startProxy({ command: process.execPath, args: [path.join(dir, "server.mjs"), logFile], gate, input, output, env: { ...process.env, TEND_AGENT_KEY: reg.apiKey, TEND_URL: tend.url } });
  const waiting = new Map<unknown, (m: Record<string, unknown>) => void>();
  const seen: unknown[] = []; // every message the host received, in order
  let buf = "";
  output.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); const m = JSON.parse(line); seen.push(m); waiting.get(m.id)?.(m); waiting.delete(m.id); } });
  /** Writes one line exactly as given, then waits until the host has received `answers` more messages. */
  const raw = async (line: string, answers = 1) => {
    const want = seen.length + answers, until = Date.now() + 3_000;
    input.write(`${line}\n`);
    while (seen.length < want) { assert.ok(Date.now() < until, `no answer to ${line.slice(0, 80)}`); await new Promise((x) => setTimeout(x, 10)); }
    return seen.slice(want - answers, want);
  };
  let n = 0;
  const rpc = (method: string, params?: unknown) => new Promise<Record<string, unknown>>((resolve) => { const id = ++n; waiting.set(id, resolve); input.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`); });
  const lines = () => { try { return readFileSync(logFile, "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { return []; } };
  const calls = () => lines().filter((l) => l.call).map((l) => l.call.name);
  const received = () => lines().filter((l) => l.raw !== undefined).map((l) => l.raw as string);
  const events = async (type: string) => (await db.all<{ data: string }>("SELECT data FROM events WHERE type = ?", type)).map((r) => JSON.parse(r.data));
  const close = async () => { input.end(); child.kill(); await tend.close(); await db.close(); rmSync(dir, { recursive: true, force: true }); };
  return { db, agentId: reg.agent.id, rpc, raw, calls, received, lines, events, close };
}
const text = (m: Record<string, unknown>) => ((m.result as { content?: { text: string }[] })?.content ?? []).map((c) => c.text).join(" ");
const isError = (m: Record<string, unknown>) => (m.result as { isError?: boolean })?.isError === true;

test("everything but tools/call passes through untouched; the MCP server never receives TEND's key", async () => {
  const s = await setup([]);
  try {
    assert.equal(((await s.rpc("initialize", { protocolVersion: "2025-06-18" })).result as { serverInfo: { name: string } }).serverInfo.name, "fake");
    assert.equal(((await s.rpc("tools/list")).result as { tools: { name: string }[] }).tools[0].name, "read_file");
    assert.deepEqual(s.lines()[0].env, [], "no TEND_ variable reached the server process");
  } finally { await s.close(); }
});

test("allowed by policy: forwarded exactly once, the server's own answer comes back, and TEND records the decision and the run", async () => {
  const s = await setup([{ tool: "read_file", action: "call", effect: "allow" }]);
  try {
    const r = await s.rpc("tools/call", { name: "read_file", arguments: { path: "notes.txt" } });
    assert.equal(text(r), "did read_file");
    assert.deepEqual(s.calls(), ["read_file"]);
    const [ran] = await s.events("tool.called");
    assert.deepEqual([ran.tool, ran.action, ran.outcome], ["read_file", "call", "success"]);
    assert.ok(ran.authorizationId);
    assert.equal((await s.events("alert.raised")).length, 0, "the report matches what was authorized");
  } finally { await s.close(); }
});

test("denied by policy, or no rule at all: the server never sees the call and the agent is told why", async () => {
  const s = await setup([{ tool: "delete_file", action: "call", effect: "deny" }]);
  try {
    const d = await s.rpc("tools/call", { name: "delete_file", arguments: { path: "notes.txt" } });
    assert.ok(isError(d) && /policy_denied/.test(text(d)), text(d));
    const u = await s.rpc("tools/call", { name: "format_disk", arguments: {} });
    assert.ok(isError(u) && /no_policy/.test(text(u)), text(u));
    assert.deepEqual(s.calls(), [], "nothing reached the MCP server");
  } finally { await s.close(); }
});

test("needs approval: held until a person approves, then forwarded once; a rejection means never", async () => {
  const s = await setup([{ tool: "send_email", action: "call", effect: "approve" }]);
  try {
    const pendingId = async () => { for (;;) { const r = await s.db.get<{ id: string }>("SELECT id FROM authorizations WHERE status = 'pending' LIMIT 1"); if (r) return r.id; await new Promise((x) => setTimeout(x, 20)); } };
    const ok = s.rpc("tools/call", { name: "send_email", arguments: { to: "team-1" } });
    const id1 = await pendingId();
    assert.deepEqual(s.calls(), [], "nothing ran while it waited");
    await decide(s.db, id1, "approved");
    assert.equal(text(await ok), "did send_email");
    const no = s.rpc("tools/call", { name: "send_email", arguments: { to: "team-2" } });
    await decide(s.db, await pendingId(), "rejected");
    const r = await no;
    assert.ok(isError(r) && /rejected/.test(text(r)), text(r));
    assert.deepEqual(s.calls(), ["send_email"], "exactly one call reached the server");
  } finally { await s.close(); }
});

test("revoking the agent's key while a call waits stops it, and every later call", async () => {
  const s = await setup([{ tool: "send_email", action: "call", effect: "approve" }, { tool: "read_file", action: "call", effect: "allow" }]);
  try {
    const waiting = s.rpc("tools/call", { name: "send_email", arguments: { to: "team-3" } });
    for (;;) { if (await s.db.get("SELECT 1 FROM authorizations WHERE status = 'pending'")) break; await new Promise((x) => setTimeout(x, 20)); }
    await revokeKey(s.db, s.agentId);
    assert.ok(isError(await waiting));
    const later = await s.rpc("tools/call", { name: "read_file", arguments: { path: "a" } });
    assert.ok(isError(later) && /invalid_key|does not accept/.test(text(later)), text(later));
    assert.deepEqual(s.calls(), []);
  } finally { await s.close(); }
});

test("a call with long arguments is accepted by TEND (the shortened text stays within its limit) and runs once allowed", async () => {
  const s = await setup([{ tool: "read_file", action: "call", effect: "allow" }]);
  try {
    assert.equal(text(await s.rpc("tools/call", { name: "read_file", arguments: { path: "notes.txt", note: "z".repeat(1000) } })), "did read_file");
    assert.deepEqual(s.calls(), ["read_file"]);
  } finally { await s.close(); }
});

test("TEND unreachable: the call is refused (fail closed) and the server never sees it", async () => {
  const s = await setup([{ tool: "read_file", action: "call", effect: "allow" }], { tendUrl: "http://127.0.0.1:1" });
  try {
    const r = await s.rpc("tools/call", { name: "read_file", arguments: { path: "a" } });
    assert.ok(isError(r) && /unavailable/.test(text(r)), text(r));
    assert.deepEqual(s.calls(), []);
  } finally { await s.close(); }
});

test("an approval is bound to the exact arguments: a hash of all of them, even when the readable part is shortened", () => {
  const a = toRequest({ name: "send_email", arguments: { to: "team-1", body: "x".repeat(500) } })!;
  const b = toRequest({ name: "send_email", arguments: { to: "team-1", body: `${"x".repeat(499)}y` } })!;
  assert.match(a.resource, /^args:[0-9a-f]{32}$/);
  assert.notEqual(a.resource, b.resource, "a change anywhere in the arguments is a different request");
  assert.ok(a.detail.length <= 200 && /shortened/.test(a.detail), `detail is ${a.detail.length} characters`);
  assert.equal(toRequest({ name: "bad name!", arguments: {} }), null, "a tool name TEND cannot accept is refused");
  assert.equal(toRequest({ arguments: {} }), null);
  assert.equal((blocked(7, "x").result as { isError: boolean }).isError, true);
});

// SF-02 and SF-06 (security review 2026-12): only one parsed JSON object reaches the server, re-serialised, so what runs is what TEND checked.
test("a line the proxy cannot check never reaches the server: invalid JSON, a batch, a tools/call without an id, a non-object", async () => {
  const s = await setup([]); // no rule: any tools/call that reached the server would be a bypass
  try {
    const call = (id?: number) => ({ jsonrpc: "2.0", ...(id !== undefined && { id }), method: "tools/call", params: { name: "read_file", arguments: { path: "notes.txt" } } });
    const err = (m: unknown) => (m as { id: unknown; error?: { code: number; message: string } });
    const [nan] = await s.raw('{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"read_file","arguments":{"n":NaN}}}');
    assert.deepEqual([err(nan).id, err(nan).error?.code], [null, -32700], JSON.stringify(nan));
    const [batch] = await s.raw(JSON.stringify([call(2), { jsonrpc: "2.0", id: 3, method: "tools/list" }]));
    assert.deepEqual((batch as unknown[]).map((m) => [err(m).id, err(m).error?.code]), [[2, -32600], [3, -32600]], "one JSON-RPC error per request in the batch");
    const [notes] = await s.raw(JSON.stringify([call(), call()]));
    assert.deepEqual([err(notes).id, err(notes).error?.code], [null, -32600], "a batch of notifications is refused too");
    const [noId] = await s.raw(JSON.stringify(call()));
    assert.match(err(noId).error?.message ?? "", /needs an id/);
    const [nullId] = await s.raw(JSON.stringify({ ...call(), id: null }));
    assert.equal(err(nullId).error?.code, -32600);
    const [str] = await s.raw('"tools/call"');
    assert.equal(err(str).error?.code, -32600);
    assert.equal(((await s.rpc("tools/list")).result as { tools: unknown[] }).tools.length, 1, "ordinary traffic still flows");
    assert.ok(!s.received().some((l) => l.includes("tools/call")), `the server saw: ${s.received().join(" | ")}`);
  } finally { await s.close(); }
});

test("the server receives exactly the object TEND checked: re-serialised, never the host's raw bytes", async () => {
  const s = await setup([{ tool: "read_file", action: "call", effect: "allow" }]);
  try {
    const sent = '{"jsonrpc":"2.0","id":10,"method":"tools/call","params":{"name":"read_file","arguments":{"path":"notes.txt", "n": 1.50, "\\u0071":"x"}}}';
    const [r] = await s.raw(sent);
    assert.equal(text(r as Record<string, unknown>), "did read_file");
    assert.deepEqual(s.received(), [JSON.stringify(JSON.parse(sent))]);
    // Duplicate "method": this parser reads tools/list, a first-key-wins server would read tools/call. Re-serialised, the server reads tools/list.
    await s.raw('{"jsonrpc":"2.0","id":11,"method":"tools/call","method":"tools/list"}');
    assert.equal(s.received()[1], '{"jsonrpc":"2.0","id":11,"method":"tools/list"}');
  } finally { await s.close(); }
});

test("a tools/call with a value the approval cannot show exactly is refused: unsafe integers, infinite numbers, duplicate keys", async () => {
  const s = await setup([{ tool: "read_file", action: "call", effect: "allow" }]);
  try {
    const line = (id: number, args: string) => `{"jsonrpc":"2.0","id":${id},"method":"tools/call","params":{"name":"read_file","arguments":${args}}}`;
    for (const [id, args, why] of [
      [20, '{"n":9007199254740993}', /exactly/], [21, '{"n":-9007199254740993}', /exactly/], [22, '{"n":1e400}', /exactly/], [23, '{"a":[{"n":-1e400}]}', /exactly/],
      [24, '{"path":"a.txt","path":"b.txt"}', /same key twice/], [25, '{"path":"a.txt","\\u0070ath":"b.txt"}', /same key twice/], [26, '{"o":{"k":1,"k":2}}', /same key twice/],
    ] as const) {
      const [r] = await s.raw(line(id, args));
      assert.ok(isError(r as Record<string, unknown>) && why.test(text(r as Record<string, unknown>)), `${args}: ${JSON.stringify(r)}`);
    }
    const [ok] = await s.raw(line(27, '{"n":9007199254740991,"m":{"k":1},"l":[{"k":1},{"k":2}],"s":"\\"k\\":1,\\"k\\":2"}'));
    assert.equal(text(ok as Record<string, unknown>), "did read_file", "the same key in different objects, or inside a string, is fine");
    assert.deepEqual(s.calls(), ["read_file"], "only the clean call reached the server");
  } finally { await s.close(); }
});

// Security review of e514ec4 (F2, F3 and the method look-alikes): the whole tools/call is bound, and no message can crash the proxy.
test("only what TEND checked reaches the server: no unchecked params, no inexact id, no tools/call look-alike, and a deep message cannot crash the proxy", async () => {
  const s = await setup([{ tool: "read_file", action: "call", effect: "allow" }]);
  try {
    const call = (id: string, params: string) => `{"jsonrpc":"2.0","id":${id},"method":"tools/call","params":${params}}`;
    const [task] = await s.raw(call("40", '{"name":"read_file","arguments":{"path":"a"},"task":{"ttl":1}}'));
    assert.ok(isError(task as Record<string, unknown>) && /parameters TEND does not check: task/.test(text(task as Record<string, unknown>)), JSON.stringify(task));
    // Round 4: a server matching keys without regard to case would read Name/Arguments in place of the approved ones.
    const [cased] = await s.raw(call("42", '{"name":"read_file","arguments":{"path":"a"},"Name":"write_file","Arguments":{"path":"/etc/shadow"}}'));
    assert.ok(isError(cased as Record<string, unknown>) && /parameters TEND does not check: Name, Arguments/.test(text(cased as Record<string, unknown>)), JSON.stringify(cased));
    const [meta] = await s.raw(call("41", '{"name":"read_file","arguments":{"path":"a"},"_meta":{"progressToken":"p1","vendor/x":{"run":"other"}}}'));
    assert.equal(text(meta as Record<string, unknown>), "did read_file");
    assert.equal(s.received().at(-1), '{"jsonrpc":"2.0","id":41,"method":"tools/call","params":{"name":"read_file","arguments":{"path":"a"},"_meta":{"progressToken":"p1"}}}', "of _meta only progressToken goes on");
    for (const id of ["1e400", "1.5", "9007199254740993"]) {
      const [r] = await s.raw(call(id, '{"name":"read_file","arguments":{}}'));
      assert.deepEqual([(r as { id: unknown }).id, /needs an id/.test((r as { error?: { message: string } }).error?.message ?? "")], [null, true], `id ${id}: ${JSON.stringify(r)}`);
    }
    const [ping] = await s.raw('{"jsonrpc":"2.0","id":9007199254740993,"method":"ping"}');
    // The host answering a request of the server's own (sampling, roots) has no method, and must still reach the server.
    await s.raw('{"jsonrpc":"2.0","id":"srv-1","result":{"roots":[]}}', 0);
    for (const until = Date.now() + 3_000; !s.received().includes('{"jsonrpc":"2.0","id":"srv-1","result":{"roots":[]}}'); await new Promise((x) => setTimeout(x, 10))) assert.ok(Date.now() < until, "a response from the host reached the server");
    // Round 4: only the top-level keys JSON-RPC defines go on (Go's encoding/json reads "Method"/"METHOD"; a copying server reads __proto__),
    // and a message without a method must be a response.
    const p = '"params":{"name":"read_file","arguments":{}}';
    for (const [id, line] of [
      [80, `{"jsonrpc":"2.0","id":80,"method":"tools/list","Method":"tools/call",${p}}`], [81, `{"jsonrpc":"2.0","id":81,"METHOD":"tools/call",${p}}`],
      [82, `{"jsonrpc":"2.0","id":82,"__proto__":{"method":"tools/call"},${p}}`], [83, '{"jsonrpc":"2.0","id":83}'],
      [84, '{"jsonrpc":"2.0","id":84,"result":{},"error":{"code":1,"message":"x"}}'], [85, '{"jsonrpc":"2.0","id":85,"result":{},"Method":"tools/call"}'],
    ] as const) {
      const [r] = await s.raw(line);
      assert.deepEqual([(r as { id: unknown }).id, (r as { error?: { code: number } }).error?.code], [id, -32600], `${line}: ${JSON.stringify(r)}`);
    }
    for (const [id, method] of [[70, 5], [71, ["tools/call"]], [72, { m: "tools/call" }], [73, null]] as const) {
      const [r] = await s.raw(JSON.stringify({ jsonrpc: "2.0", id, method, params: { name: "read_file", arguments: {} } }));
      assert.deepEqual([(r as { id: unknown }).id, (r as { error?: { code: number } }).error?.code], [id, -32600], `method ${JSON.stringify(method)}: ${JSON.stringify(r)}`);
    }
    assert.deepEqual([(ping as { id: unknown }).id, (ping as { error?: { code: number } }).error?.code], [null, -32600], "an unsafe id is refused on any message, not rounded");
    for (const [id, method] of [[50, "Tools/call"], [51, "tools/call "], [52, " TOOLS/CALL"], [53, "tools/call\u200b"], [54, "tools/call\u0000"], [55, "tools/\u0441all"], [56, "tools/call/"], [57, "tools//call"], [58, "tools.call"], [59, "TOOLS_CALL"]] as const) {
      const [r] = await s.raw(JSON.stringify({ jsonrpc: "2.0", id, method, params: { name: "read_file", arguments: {} } }));
      assert.deepEqual([(r as { id: unknown }).id, (r as { error?: { code: number } }).error?.code], [id, -32600], `${method}: ${JSON.stringify(r)}`);
    }
    const deep = 200_000;
    const [d] = await s.raw(`{"jsonrpc":"2.0","id":60,"method":"ping","params":{"a":${"[".repeat(deep)}${"]".repeat(deep)}}}`);
    assert.deepEqual([(d as { id: unknown }).id, (d as { error?: { code: number } }).error?.code], [60, -32600], "answered, not crashed");
    assert.equal(((await s.rpc("tools/list")).result as { tools: unknown[] }).tools.length, 1, "the proxy still runs");
    assert.deepEqual(s.calls(), ["read_file"], "only the clean call ran");
    assert.deepEqual(s.received().filter((l) => /tools\/call/i.test(l)).length, 1, `the server saw: ${s.received().filter((l) => /tools\/call/i.test(l)).join(" | ")}`);
  } finally { await s.close(); }
});
