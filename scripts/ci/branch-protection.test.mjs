// docs/branch-protection-main.json (applied to main by the owner) must require exactly the checks the workflows produce, bound to the GitHub
// Actions app, and keep the protections that stop direct, forced or admin pushes. The workflows are parsed as YAML, not matched as text.
// A tripwire against careless workflow edits: whoever can edit security.yml in a pull request can edit this test too; review and the ruleset
// on main are the real control.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import yaml from "js-yaml";

const root = path.resolve(import.meta.dirname, "../..");
const read = (f) => readFileSync(path.join(root, f), "utf8");
const ACTIONS_APP = 15368;
const REQUIRED = { "security-gate": "security.yml", analyze: "codeql.yml", gitleaks: "secret-history.yml" };
const workflows = Object.fromEntries(readdirSync(path.join(root, ".github/workflows")).filter((f) => /\.ya?ml$/.test(f))
  .map((f) => [f, yaml.load(read(`.github/workflows/${f}`))]));

test("BP-1 every required check is a real workflow job, reported by GitHub Actions; main cannot be pushed to directly", () => {
  const p = JSON.parse(read("docs/branch-protection-main.json"));
  assert.deepEqual(p.required_status_checks.checks.map((c) => c.context).sort(), Object.keys(REQUIRED).sort());
  for (const c of p.required_status_checks.checks) {
    assert.equal(c.app_id, ACTIONS_APP, `${c.context}: only GitHub Actions may satisfy it`);
    const wf = workflows[REQUIRED[c.context]];
    assert.ok(wf?.jobs?.[c.context], `${REQUIRED[c.context]} has a job with the id ${c.context}`);
    assert.equal(wf.jobs[c.context].name ?? c.context, c.context, `${c.context} is a job in ${REQUIRED[c.context]}, reported under that name`);
    assert.ok(wf.on && "pull_request" in wf.on, `${REQUIRED[c.context]} runs on pull requests, so the check can pass`);
  }
  // No other job in any workflow reports a required check's name (a check run under that name, from GitHub Actions, would satisfy the rule).
  for (const [file, wf] of Object.entries(workflows)) {
    for (const [id, job] of Object.entries(wf?.jobs ?? {})) {
      // a name built by an expression (or a matrix) could expand to a required check's name, which a text check cannot see
      assert.ok(!String(job?.name ?? "").includes("${{"), `${file} job ${id}: no expression in a job name`);
      for (const n of new Set([id, job?.name])) {
        if (n in REQUIRED) assert.ok(file === REQUIRED[n] && id === n, `${file} job ${id} also reports "${n}"`);
      }
    }
  }
  assert.equal(p.required_status_checks.strict, true);
  assert.equal(p.enforce_admins, true);
  assert.ok(p.required_pull_request_reviews, "a pull request is required");
  assert.equal(p.allow_force_pushes, false);
  assert.equal(p.allow_deletions, false);
});

test("BP-2 security-gate waits for every other job in security.yml, runs even when one was cancelled or skipped, and passes only on success", () => {
  const wf = workflows["security.yml"];
  const { "security-gate": gate, ...others } = wf.jobs;
  // needs is compared as a set: every other job, so none can fail without failing the gate
  assert.deepEqual([...gate.needs].sort(), Object.keys(others).sort(), "a job missing from needs would not hold the gate");
  // The whole job, exactly: if: always() so a failed or cancelled job gives a failing gate, never a skipped one; one step with no if: (a job
  // of skipped steps is green); no job-level env, shell or defaults that could change what the script does; and the script itself.
  assert.deepEqual({ ...gate, needs: [...gate.needs].sort() }, {
    name: "security-gate",
    if: "always()",
    needs: Object.keys(others).sort(),
    "runs-on": "ubuntu-latest",
    "timeout-minutes": 5,
    steps: [{
      name: "every security job passed",
      env: { RESULTS: "${{ toJSON(needs) }}" },
      run: [
        "node -e '",
        "  const r = JSON.parse(process.env.RESULTS);",
        '  const bad = Object.entries(r).filter(([, v]) => v.result !== "success");',
        '  for (const [k, v] of Object.entries(r)) console.log(`${v.result === "success" ? "ok  " : "FAIL"} ${k}: ${v.result}`);',
        "  if (bad.length) process.exit(1);'",
        "",
      ].join("\n"),
    }],
  }, "the security-gate job, exactly");
  // what the job inherits from the workflow: no defaults (a run shell of `true {0}` makes every step a no-op), and only this env
  assert.ok(!("defaults" in wf), "no workflow-level defaults");
  assert.deepEqual(wf.env, { CI: "true", NEXT_TELEMETRY_DISABLED: "1" }, "workflow env (e.g. no NODE_OPTIONS)");
  for (const [id, job] of Object.entries(wf.jobs)) {
    assert.ok(!("defaults" in job), `${id}: no job-level defaults`);
    assert.ok(!("continue-on-error" in job), `${id}: no continue-on-error`);
    for (const s of job.steps ?? []) assert.ok(!("continue-on-error" in s), `${id}: no step with continue-on-error`);
  }
});
