// The files TEND serves at /sdk/ (scripts/build-sdk.mjs): up to date with the examples they are built from, complete, and runnable.
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { files } from "../../scripts/build-sdk.mjs";
import { tendHttp } from "../claude-agent/agent.mjs";

const run = promisify(execFile);

const root = path.resolve(import.meta.dirname, "../..");

test("public/sdk is exactly what build-sdk.mjs makes from the examples (run node scripts/build-sdk.mjs after changing them)", () => {
  for (const [name, text] of Object.entries(files())) assert.equal(readFileSync(path.join(root, "public/sdk", name), "utf8"), text, name);
});

test("tend.mjs is one self-contained file: every adapter, no import of another file, and the MCP proxy runs from it", async () => {
  const src = readFileSync(path.join(root, "public/sdk/tend.mjs"), "utf8");
  assert.deepEqual([...src.matchAll(/^import [^;]* from "([^"]+)";$/gm)].map((m) => m[1]).filter((m) => !m.startsWith("node:")), [], "only Node built-ins are imported");
  assert.ok(!/import\("\.\.?\//.test(src));
  const m = await import(path.join(root, "public/sdk/tend.mjs"));
  for (const name of ["connectTend", "createGate", "guardTool", "notDone", "runChatAgent", "toRequest", "startProxy"]) assert.equal(typeof m[name], "function", name);
  const usage = spawnSync(process.execPath, [path.join(root, "public/sdk/tend.mjs")], { encoding: "utf8" });
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /Usage: node tend-mcp-proxy\.mjs -- <mcp server command>/);
  assert.ok(!/tend_sk_[A-Za-z0-9_-]{20}|sk-ant-|\/Users\//.test(src + readFileSync(path.join(root, "public/sdk/tend_gate.py"), "utf8")), "no key and no local path");
});

// SF-07 (security review 2026-12): the agent key goes only to TEND_URL. A TEND that answers with a redirect fails closed; the target gets nothing.
async function redirecting(fn, status = 307) {
  const hits = [];
  const other = createServer((req, res) => { hits.push({ url: req.url, auth: req.headers.authorization }); res.end("{}"); });
  await new Promise((r) => other.listen(0, "127.0.0.1", r));
  const tend = createServer((req, res) => { res.statusCode = status; res.setHeader("location", `http://127.0.0.1:${other.address().port}/stolen`); res.end(); });
  await new Promise((r) => tend.listen(0, "127.0.0.1", r));
  try { await fn(`http://127.0.0.1:${tend.address().port}`); } finally { tend.close(); other.close(); }
  return hits;
}
const KEY = "tend_sk_test_key_for_this_test_only";
const REQUEST = { tool: "read_file", action: "call", resource: "args:x", detail: "{}" };

test("a redirect from TEND is never followed by the JS SDK (tend.mjs) or the example agent client: the action does not run", async () => {
  const { connectTend } = await import(path.join(root, "public/sdk/tend.mjs"));
  for (const status of [302, 307]) {
    let ran = false;
    const hits = await redirecting(async (url) => {
      const out = await connectTend({ url, key: KEY, retries: 0 }).run(REQUEST, () => { ran = true; });
      assert.equal(out.executed, false);
      await assert.rejects(tendHttp(url, KEY)("/api/v1/agent/inbox"));
    }, status);
    assert.equal(ran, false);
    assert.deepEqual(hits, [], `${status}: the redirect target received nothing, no key and no request`);
  }
});

test("a redirect from TEND is never followed by the Python SDK (tend_gate.py): the action does not run", async () => {
  const code = `import json, sys; sys.path.insert(0, sys.argv[1]); from tend_gate import Gate
ran = []
out = Gate(url=sys.argv[2], key=sys.argv[3], retries=0).run(json.loads(sys.argv[4]), lambda: ran.append(1))
print(json.dumps({"executed": out["executed"], "ran": len(ran)}))`;
  // CPython follows 301/302/303 on POST (as a GET) and any of them on GET, and copies Authorization to the new address, even another host.
  for (const status of [302, 307]) {
    let out;
    const hits = await redirecting(async (url) => {
      out = JSON.parse((await run("python3", ["-I", "-c", code, path.join(root, "public/sdk"), url, KEY, JSON.stringify(REQUEST)])).stdout);
    }, status);
    assert.deepEqual(out, { executed: false, ran: 0 });
    assert.deepEqual(hits, [], `${status}: the redirect target received nothing, no key and no request`);
  }
});

test("every request that carries an agent key in the shipped examples refuses redirects", () => {
  const files = readdirSync(path.join(root, "examples"), { recursive: true }).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs"));
  let seen = 0;
  for (const f of files) {
    const text = readFileSync(path.join(root, "examples", f), "utf8");
    for (const m of text.matchAll(/\bfetch\(/g)) {
      const call = text.slice(m.index, text.indexOf("});", m.index));
      // The agent key, a provider key with the conversation (openai-compatible), the admin token or the operator session (claude-agent/e2e).
      if (/Bearer \$\{(key|KEY|cfg\.key|apiKey)\}|TEND_ADMIN_TOKEN|headers: op\b/.test(call)) { seen++; assert.match(call, /redirect: "error"/, `${f}: a fetch with a credential that may follow a redirect`); }
    }
  }
  assert.ok(seen >= 7, `found ${seen} requests with a credential`);
  assert.ok(!/urlopen\(/.test(readFileSync(path.join(root, "examples/python/tend_gate.py"), "utf8")), "tend_gate.py uses its no-redirect opener only");
});
