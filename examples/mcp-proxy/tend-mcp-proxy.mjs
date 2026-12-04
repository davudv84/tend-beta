#!/usr/bin/env node
// TEND in front of any MCP server, for any MCP-capable agent (Claude Desktop, Claude Code, an Agents SDK, Hermes Agent, your own client).
// The agent's MCP host starts this proxy instead of the server; the proxy starts the real server and passes every message on (one JSON object
// per line, re-serialised; anything else, such as invalid JSON or a batch, is refused), EXCEPT `tools/call`: that is allowed only if TEND allows exactly that tool with exactly those arguments (by policy, or because a person approved
// it), and then it is forwarded once. Anything else (refused, rejected, expired, revoked, TEND unreachable) answers the host with a tool error and
// the real server never sees the call. Every decision and every forwarded call is in TEND's audit log.
//
//   In the MCP host's configuration, instead of  { "command": "npx", "args": ["-y", "some-mcp-server", ...] }  use:
//   { "command": "node", "args": ["/path/to/tend-mcp-proxy.mjs", "--", "npx", "-y", "some-mcp-server", ...],
//     "env": { "TEND_URL": "http://localhost:3000", "TEND_AGENT_KEY": "tend_sk_..." } }
//
// In TEND each MCP tool is a tool name with the action "call", for example a rule  { tool: "read_file", action: "call", effect: "allow" }.
// The approval shows the arguments; it is bound to all of them through a hash in `resource`, so a person approves exactly what will run.
// What this cannot stop: a host configured to start the real server directly, or a server that is reachable some other way. See docs/connectivity.md.
// Transport: MCP stdio (newline-delimited JSON-RPC 2.0). No dependencies.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createInterface } from "node:readline";
import { connectTend } from "../claude-quickstart/tend-client.mjs";

const ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const log = (m) => process.stderr.write(`[tend-mcp-proxy] ${m}\n`); // stdout belongs to the protocol

const sha = (text) => createHash("sha256").update(text).digest("hex");
/**
 * The arguments as TEND's rules see them (`when` conditions): the same structure, with long strings and long lists replaced by their hash
 * and length, so the request stays small. Too large or too deep even then: null, and rules with conditions do not match (they fail closed).
 */
export function summarize(args) {
  const walk = (v, depth) => {
    if (typeof v === "string") return v.length <= 256 ? v : { sha256: sha(v), length: v.length };
    if (Array.isArray(v)) return v.length <= 50 && depth < 4 ? v.map((x) => walk(x, depth + 1)) : { sha256: sha(JSON.stringify(v)), length: v.length };
    if (v && typeof v === "object") return depth < 4 ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, depth + 1)])) : { sha256: sha(JSON.stringify(v)) };
    return typeof v === "number" || typeof v === "boolean" || v === null ? v : String(v);
  };
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  const out = walk(args, 0);
  return JSON.stringify(out).length <= 3_500 ? out : null;
}

/** What TEND is asked for one tools/call: the tool, "call", a hash of the full arguments, the readable arguments (shortened if long) and their summary. */
export function toRequest(params) {
  const name = params?.name, args = params?.arguments ?? {};
  if (typeof name !== "string" || !ID.test(name)) return null;
  const text = JSON.stringify(args);
  const resource = `args:${sha(text).slice(0, 32)}`;
  const more = "… (shortened; bound to all arguments)"; // TEND accepts at most 200 characters of detail
  const detail = text.length <= 200 ? text : `${text.slice(0, 200 - more.length)}${more}`;
  const summary = summarize(args);
  return { tool: name, action: "call", resource, detail, ...(summary && Object.keys(summary).length && { args: summary }) };
}

/** A tool error the host shows to the model, so it can tell the user that the action did not happen. */
export const blocked = (id, why) => ({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: `Not done: TEND did not allow this tool call (${why}).` }], isError: true } });
/** A JSON-RPC error for a message the proxy refuses to pass on (id null when it had no id to answer). */
const rpcError = (id, message, code = -32600) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message: `TEND proxy: ${message}; nothing was forwarded` } });

/**
 * True when an object in this JSON text (already accepted by JSON.parse) has the same key twice, escaped or not: JSON.parse keeps the last one,
 * other parsers the first, so the server could read a different value from the one a person approved.
 */
function duplicateKeys(text) {
  const open = [], colon = /\s*:/y; // one Set of keys per open object, null per open array
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "{") open.push(new Set());
    else if (c === "[") open.push(null);
    else if (c === "}" || c === "]") open.pop();
    else if (c === '"') {
      let j = i + 1;
      while (text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      colon.lastIndex = j + 1;
      const keys = open.at(-1);
      if (keys && colon.test(text)) { const k = JSON.parse(text.slice(i, j + 1)); if (keys.has(k)) return true; keys.add(k); }
      i = j;
    }
  }
  return false;
}
/** A number JSON.parse could not keep exactly: beyond 2^53 (9007199254740993 reads as ...992) or infinite (1e400). */
const inexact = (v) => (typeof v === "number" ? !Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v)) : !!v && typeof v === "object" && Object.values(v).some(inexact));

export function startProxy({ command, args, gate, input = process.stdin, output = process.stdout, env = process.env }) {
  // The real server gets the environment minus TEND's settings: it never holds the agent's TEND key.
  const childEnv = Object.fromEntries(Object.entries(env).filter(([k]) => !k.startsWith("TEND_")));
  const server = spawn(command, args, { stdio: ["pipe", "pipe", "inherit"], env: childEnv });
  const send = (stream, msg) => stream.write(`${JSON.stringify(msg)}\n`);
  const pending = new Map(); // forwarded tools/call id -> resolve(response), so the result is known before it is reported
  server.on("exit", (code) => { log(`MCP server exited (${code})`); output.end?.(); });

  createInterface({ input: server.stdout }).on("line", (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return output.write(`${line}\n`); }
    if (msg && msg.id !== undefined && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
    output.write(`${line}\n`);
  });

  createInterface({ input }).on("line", async (line) => {
    // Only a single parsed JSON object goes on, re-serialised: the server reads exactly what TEND checked. A line this parser rejects (NaN) or
    // a batch could still hold a tools/call another parser accepts, so it is refused, never passed through as it came.
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return send(output, rpcError(null, "not valid JSON", -32700)); }
    if (Array.isArray(msg)) {
      const ids = msg.filter((m) => m && typeof m === "object" && m.id !== undefined && m.id !== null).map((m) => m.id);
      log("refused a JSON-RPC batch");
      return send(output, ids.length ? ids.map((id) => rpcError(id, "batches are not accepted, send each message on its own")) : rpcError(null, "batches are not accepted"));
    }
    if (!msg || typeof msg !== "object") return send(output, rpcError(null, "not a JSON-RPC message"));
    const id = typeof msg.id === "string" || Number.isSafeInteger(msg.id) ? msg.id : null; // 1e400 would be written back as null
    if (typeof msg.id === "number" && id === null) return send(output, rpcError(null, "this needs an id that is a string or a whole number up to 2^53"));
    // Only the keys JSON-RPC defines go on: a server that reads keys without regard to case (Go's encoding/json) would take "Method" or
    // "METHOD" as the method, and one that copies objects would take "__proto__". A message without a method is a response: result or error.
    const keys = Object.hasOwn(msg, "method") ? ["jsonrpc", "id", "method", "params"] : ["jsonrpc", "id", "result", "error"];
    const odd = Object.keys(msg).filter((k) => !keys.includes(k));
    if (odd.length) return send(output, rpcError(id, `keys TEND does not pass on: ${odd.join(", ").slice(0, 80)}`));
    if (!Object.hasOwn(msg, "method") && Object.hasOwn(msg, "result") === Object.hasOwn(msg, "error")) return send(output, rpcError(id, "a message needs a method, or a result or an error"));
    if (msg.method !== undefined && typeof msg.method !== "string") return send(output, rpcError(id, "the method must be a string"));
    if (typeof msg.method === "string" && /[^\x20-\x7e]/.test(msg.method)) return send(output, rpcError(id, "a method name must be printable ASCII")); // "tools/call" + U+200B
    if (msg.method !== "tools/call") {
      // A look-alike (Tools/call, "tools/call ", tools.call, tools//call) is refused: a lenient server might run it, and TEND never saw it.
      if (typeof msg.method === "string" && msg.method.replace(/[^A-Za-z]/g, "").toLowerCase() === "toolscall") return send(output, rpcError(id, "the method must be exactly tools/call"));
      try { return send(server.stdin, msg); } catch { return send(output, rpcError(id, "a message nested too deeply to pass on")); }
    }
    if (id === null) return send(output, rpcError(null, "a tools/call needs an id (a string or a whole number)"));
    const p = msg.params ?? {}, extra = Object.keys(p).filter((k) => !["name", "arguments", "_meta"].includes(k));
    let req, unsafe;
    try {
      unsafe = extra.length ? `parameters TEND does not check: ${extra.join(", ").slice(0, 80)}` : duplicateKeys(line) ? "an object with the same key twice" : inexact(msg.params) ? "a number that cannot be passed on exactly" : "";
      req = toRequest(msg.params);
    } catch { unsafe = "arguments TEND cannot check"; }
    if (unsafe) return send(output, blocked(id, unsafe));
    if (!req) return send(output, blocked(id, "tool name TEND cannot accept"));
    // What the server gets is rebuilt from what TEND checked. Of _meta only progressToken goes on (the field the spec defines for a request; it
    // changes no result): binding the rest into the hash would have a person approve values the approval does not show.
    const pt = p._meta?.progressToken;
    const call = { jsonrpc: "2.0", id, method: "tools/call", params: { name: p.name, arguments: p.arguments ?? {}, ...((typeof pt === "string" || typeof pt === "number") && { _meta: { progressToken: pt } }) } };
    let response;
    const out = await gate.run(req, () => new Promise((resolve) => {
      pending.set(id, resolve);
      send(server.stdin, call); // exactly what TEND was asked about, once
    }).then((r) => { response = r; if (r.error || r.result?.isError) throw new Error("tool reported an error"); return "ok"; }));
    if (response) return send(output, response); // the server's own answer, whatever it was
    send(output, blocked(id, `${out.outcome}${out.reason ? `: ${out.reason}` : ""}${out.detail ? `; ${out.detail}` : ""}`));
  }).on("close", () => server.stdin.end());
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await import("../real-agents/node-check.mjs");
  const sep = process.argv.indexOf("--");
  const [command, ...args] = sep > 0 ? process.argv.slice(sep + 1) : [];
  if (!command) {
    log('Usage: node tend-mcp-proxy.mjs -- <mcp server command> [args...]   (with TEND_URL and TEND_AGENT_KEY in the environment)');
    process.exit(2);
  }
  let gate;
  try {
    const timeout = Number(process.env.TEND_APPROVAL_TIMEOUT_MS ?? 120_000);
    gate = connectTend({ approvalTimeoutMs: timeout, onPending: () => log("waiting for a person to decide in TEND (Approvals, or: npm run tend -- pending)") });
  } catch (e) {
    log(e.message.split("\n")[0]);
    process.exit(2);
  }
  startProxy({ command, args, gate });
}
