// Round-4 review of 0863e01 and b75d0bd. Fails until both are closed.
//   node --test redteam/round4-key-case-and-glob.test.mjs
// 1. The proxy passes on every top-level key it does not know, and a message with no "method" at all. Go's encoding/json (Go MCP servers such
//    as mcp-go) matches keys without regard to case, and the last match wins: {"method":"tools/list","Method":"tools/call",...} and
//    {"METHOD":"tools/call",...} are a tools/call to such a server, and TEND is never asked.
// 2. Glob: brace alternatives leave the searched folder without a leading / or a literal ".." step: {..,a}/{..,a}/x and {/,}etc/x
//    (Node's own fs.globSync follows both).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { toRequest } from "../examples/hooks/tend-hooks.mjs";
import { startProxy } from "../examples/mcp-proxy/tend-mcp-proxy.mjs";

// Reads the method the way Go's encoding/json does for a field tagged `json:"method"`: any key equal to "method" ignoring case, last one wins.
const GO_LIKE_SERVER = `
import { appendFileSync } from "node:fs"; import { createInterface } from "node:readline";
createInterface({ input: process.stdin }).on("line", (l) => {
  let m; try { m = JSON.parse(l); } catch { return; }
  let method; for (const [k, v] of Object.entries(m)) if (k.toLowerCase() === "method") method = v;
  if (method === "tools/call") appendFileSync(process.argv[2], l + "\\n");
  if (m.id !== undefined) process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: {} }) + "\\n");
});`;

test("proxy: no spelling of the method key gets a tools/call to the server without TEND", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "tend-r4-"));
  writeFileSync(path.join(dir, "server.mjs"), GO_LIKE_SERVER);
  const ran = path.join(dir, "ran.log");
  writeFileSync(ran, "");
  let asked = 0;
  const gate = { run: async () => { asked++; return { outcome: "denied" }; } }; // TEND refuses everything
  const input = new PassThrough(), output = new PassThrough();
  output.resume();
  const child = startProxy({ command: process.execPath, args: [path.join(dir, "server.mjs"), ran], gate, input, output, env: {} });
  const params = '"params":{"name":"read_file","arguments":{"path":"/etc/shadow"}}';
  for (const line of [
    `{"jsonrpc":"2.0","id":1,"method":"tools/list","Method":"tools/call",${params}}`,
    `{"jsonrpc":"2.0","id":2,"METHOD":"tools/call",${params}}`,
    `{"jsonrpc":"2.0","id":3,"Method":"tools/call",${params}}`,
  ]) input.write(line + "\n");
  await new Promise((r) => setTimeout(r, 1500));
  input.end(); child.kill();
  assert.equal(readFileSync(ran, "utf8"), "", `the server ran a tools/call that TEND never saw (TEND asked ${asked} times)`);
});

test("hooks: a Glob pattern whose brace alternatives leave the searched folder is refused", () => {
  for (const pattern of ["{..,a}/{..,a}/outside/*", ".{.,}/.{.,}/outside/*", "{/,}etc/*"]) {
    const r = toRequest("Glob", { path: "/home/user/project", pattern });
    assert.ok(r.outside || r.hidden, `Glob ${pattern} goes to TEND as ${JSON.stringify(r.args)}`);
  }
});
