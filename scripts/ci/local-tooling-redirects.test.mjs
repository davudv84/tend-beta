// Test tooling talks only to a throwaway local server and must never follow a redirect to anywhere else: every fetch to that server says so.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const root = path.resolve(import.meta.dirname, "../..");
const FILES = ["redteam/live/lib.mjs", "redteam/live/rbac-matrix.mjs", "redteam/live/tenant-matrix.mjs", "scripts/mfa-e2e.mjs", "scripts/enforcement-demo.mjs"];

test("REDIRECT-1 every fetch in the local test tooling reads redirects instead of following them (manual or error)", () => {
  for (const f of FILES) {
    const text = readFileSync(path.join(root, f), "utf8");
    const calls = [...text.matchAll(/\bfetch\(/g)];
    assert.ok(calls.length > 0, f);
    for (const m of calls) {
      const call = text.slice(m.index, text.indexOf("\n", m.index + 600) === -1 ? undefined : m.index + 600);
      assert.match(call.slice(0, call.search(/\n\s*(const|let|return|async|if|for)\b/) > 0 ? call.search(/\n\s*(const|let|return|async|if|for)\b/) : undefined), /redirect: "(manual|error)"/, `${f}: a fetch that may follow redirects`);
    }
  }
});

test("REDIRECT-2 the red-team harness refuses a non-loopback target", () => {
  const lib = readFileSync(path.join(root, "redteam/live/lib.mjs"), "utf8");
  assert.match(lib, /\^http:\\\/\\\/\(127\\\.0\\\.0\\\.1\|localhost\)\(:\\d\+\)\?\$/);
  assert.match(lib, /refuses to run against non-local targets/);
});
