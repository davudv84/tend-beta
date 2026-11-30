// docs/branch-protection-main.json (applied to main by the owner) must require exactly the checks the workflows produce, bound to the GitHub
// Actions app, and keep the protections that stop direct, forced or admin pushes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const root = path.resolve(import.meta.dirname, "../..");
const read = (f) => readFileSync(path.join(root, f), "utf8");
const ACTIONS_APP = 15368;

test("BP-1 every required check is a real workflow job, reported by GitHub Actions; main cannot be pushed to directly", () => {
  const p = JSON.parse(read("docs/branch-protection-main.json"));
  const jobs = { "security-gate": ".github/workflows/security.yml", analyze: ".github/workflows/codeql.yml", gitleaks: ".github/workflows/secret-history.yml" };
  assert.deepEqual(p.required_status_checks.checks.map((c) => c.context).sort(), Object.keys(jobs).sort());
  for (const c of p.required_status_checks.checks) {
    assert.equal(c.app_id, ACTIONS_APP, `${c.context}: only GitHub Actions may satisfy it`);
    const wf = read(jobs[c.context]);
    assert.match(wf, new RegExp(`^  ${c.context}:\\n(    .*\\n)*?    (name: ${c.context}\\n|runs-on:)`, "m"), `${c.context} is a job in ${jobs[c.context]}`);
    assert.match(wf, /^  pull_request:/m, `${jobs[c.context]} runs on pull requests, so the check can pass`);
  }
  assert.equal(p.required_status_checks.strict, true);
  assert.equal(p.enforce_admins, true);
  assert.ok(p.required_pull_request_reviews, "a pull request is required");
  assert.equal(p.allow_force_pushes, false);
  assert.equal(p.allow_deletions, false);
});

test("BP-2 security-gate waits for every other job in security.yml, runs even when one was cancelled or skipped, and passes only on success", () => {
  const wf = read(".github/workflows/security.yml");
  const jobs = [...wf.slice(wf.indexOf("\njobs:\n")).matchAll(/^ {2}([\w-]+):\s*(#.*)?$/gm)].map((m) => m[1]);
  const gate = /^ {2}security-gate:\n((?: {4}.*\n|\s*\n)*)/m.exec(wf)?.[1] ?? "";
  const needs = /^ {4}needs: \[(.*)\]$/m.exec(gate)?.[1].split(",").map((s) => s.trim()) ?? [];
  assert.deepEqual(needs.sort(), jobs.filter((j) => j !== "security-gate").sort(), "a job missing from needs would not hold the gate");
  assert.match(gate, /^ {4}if: always\(\)$/m, "a failed or cancelled job still produces a failing gate, never a skipped one");
  // The one step, exactly: an `if:` on it would skip it (a job of skipped steps is green), and any edit to the script could make it pass all.
  assert.equal(gate.slice(gate.indexOf("    steps:\n")).trimEnd(), [
    "    steps:",
    "      - name: every security job passed",
    "        env:",
    "          RESULTS: ${{ toJSON(needs) }}",
    "        run: |",
    "          node -e '",
    "            const r = JSON.parse(process.env.RESULTS);",
    '            const bad = Object.entries(r).filter(([, v]) => v.result !== "success");',
    '            for (const [k, v] of Object.entries(r)) console.log(`${v.result === "success" ? "ok  " : "FAIL"} ${k}: ${v.result}`);',
    "            if (bad.length) process.exit(1);'",
  ].join("\n"), "security-gate has exactly one step, with no if:, running exactly this check");
  assert.doesNotMatch(wf, /^\s*continue-on-error:/m);
});
