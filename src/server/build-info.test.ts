import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { buildCommit } from "./build-info.ts";

test("T-20 buildCommit returns only a git sha from VERCEL_GIT_COMMIT_SHA, else null", () => {
  const sha = "4f356d4" + "a".repeat(33);
  assert.equal(buildCommit({ VERCEL_GIT_COMMIT_SHA: sha }), sha);
  assert.equal(buildCommit({ VERCEL_GIT_COMMIT_SHA: ` ${sha.toUpperCase()}\n` }), sha, "trimmed and lower-cased");
  for (const bad of [undefined, "", "main", "not a sha", "abc", "4f356d4; echo $SECRET", "g".repeat(40), "a".repeat(65)]) assert.equal(buildCommit({ VERCEL_GIT_COMMIT_SHA: bad }), null, String(bad));
  assert.equal(buildCommit({ OTHER: sha }), null, "no other variable is read");
});

test("T-20 the health route reports it as `commit`", () => {
  const src = readFileSync(path.join(import.meta.dirname, "..", "app", "api", "health", "route.ts"), "utf8");
  assert.match(src, /commit: buildCommit\(\)/);
});
