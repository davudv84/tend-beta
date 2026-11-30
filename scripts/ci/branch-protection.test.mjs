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
