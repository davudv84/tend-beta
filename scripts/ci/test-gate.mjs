#!/usr/bin/env node
// Runs the unit and integration suite exactly as `npm test` does (the file list is read from package.json, so the two cannot drift apart) and
// fails unless every test really ran and passed:
//   - any failed or cancelled test fails;
//   - a skipped test fails unless its reason is allow-listed in ci/test-policy.json (with a written why);
//   - fewer tests than ci/test-policy.json `minTests` fails, so a deleted or no-longer-matched test file cannot pass unnoticed;
//   - with CI set, TEND_TEST_DATABASE_URL must be set: the PostgreSQL tests may not be skipped there.
// Options for CI's split jobs:
//   --allow-db-skip      the unit job: tests skipped ONLY for want of TEND_TEST_DATABASE_URL are allowed (and the URL is not required), because the
//                        PostgreSQL job runs every one of those files through this gate with the URL set and no such allowance
//   --files "<paths>"    run these test files instead of the npm test list (the PostgreSQL job), with --min <n> as the floor
//   --test-timeout <ms>  passed to the runner: a test (with process isolation, also a test file whose process never exits) that runs longer is
//                        stopped and fails the gate by name, instead of hanging until the job's timeout. The gate's watchdog (below) only
//                        sees silence: a test that prints output forever is not stopped by it; the step's timeout-minutes is the backstop
// Exit 0 only when all of that holds. Used by .github/workflows/security.yml; runs locally the same way:  npm run test:gate
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
// --tap <file> and --policy <file> are for the gate's own tests (scripts/ci/gates.test.mjs): judge a saved run instead of running the suite.
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const policy = JSON.parse(readFileSync(arg("--policy") ?? path.join(root, "ci/test-policy.json"), "utf8"));
const allowDbSkip = process.argv.includes("--allow-db-skip");
const files = arg("--files");
const minTests = files ? Number(arg("--min") ?? 1) : policy.minTests;
const DB_SKIP = /TEND_TEST_DATABASE_URL/;
const timeout = arg("--test-timeout");
if (process.argv.includes("--test-timeout") && !/^[1-9]\d*$/.test(timeout ?? "")) { console.error(`test-gate: --test-timeout needs a positive number of milliseconds, not ${timeout}`); process.exit(1); }
const runnerFlags = `--test --test-reporter=tap${timeout ? ` --test-timeout=${timeout}` : ""}`;

if (!arg("--tap") && process.env.CI && !process.env.TEND_TEST_DATABASE_URL && !allowDbSkip) {
  console.error("test-gate: CI is set but TEND_TEST_DATABASE_URL is not. The PostgreSQL tests must run in CI.");
  process.exit(1);
}

// "node --no-warnings --test <files…>": add the TAP reporter right after --test.
const cmd = pkg.scripts.test;
if (!/\bnode\b.*--test\b/.test(cmd)) { console.error(`test-gate: unexpected test script: ${cmd}`); process.exit(1); }
const withTap = files
  ? `node --no-warnings ${runnerFlags} ${files.split(/\s+/).filter(Boolean).map((f) => JSON.stringify(f)).join(" ")}`
  : cmd.replace(/--test\b/, runnerFlags);
if (files && !files.trim()) { console.error("test-gate: --files was given an empty list."); process.exit(1); }

// Watchdog (with --test-timeout): Node 24 does not stop a test file whose process never exits, so the gate does, without the runner's help.
// A healthy run reports at least one test per --test-timeout; after that plus GRACE_MS with no output, the gate kills the test-file processes,
// so the runner reports each by name and flushes what it holds back, then kills the whole process group. Not --test-force-exit: that would
// let a file with a leaked handle pass.
const GRACE_MS = 10_000;
let tap = "", code = 0, stalled = false;
const killed = [];
if (arg("--tap")) tap = readFileSync(arg("--tap"), "utf8");
else {
  // detached: its own process group, so the runner, the test files and anything they started can be killed together
  const child = spawn(withTap, { cwd: root, shell: true, detached: true, stdio: ["ignore", "pipe", "inherit"], env: process.env });
  const killGroup = () => { try { process.kill(-child.pid, "SIGKILL"); } catch { /* already gone */ } };
  for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(sig, () => { killGroup(); process.exit(1); });
  const ps = (args) => spawnSync("ps", args, { encoding: "utf8" }).stdout ?? "";
  const childrenOf = (pid) => ps(["-A", "-o", "pid=,ppid="]).trim().split("\n").map((l) => l.trim().split(/\s+/).map(Number)).filter(([, pp]) => pp === pid).map(([p]) => p);
  let idle;
  const arm = () => {
    if (!timeout) return;
    clearTimeout(idle);
    idle = setTimeout(() => {
      stalled = true;
      // the shell may have exec'd the runner (child.pid is node) or not (the runner is its child)
      const runner = /node/.test(ps(["-o", "comm=", "-p", String(child.pid)])) ? child.pid : childrenOf(child.pid)[0];
      // named here too: the runner does not always report a killed file (Node 24, when its test was already cancelled)
      for (const p of runner ? childrenOf(runner) : []) {
        killed.push(ps(["-o", "args=", "-p", String(p)]).trim() || `process ${p}`);
        try { process.kill(p, "SIGKILL"); } catch { /* already gone */ }
      }
      setTimeout(killGroup, GRACE_MS).unref(); // the runner did not finish its report either
    }, Number(timeout) + GRACE_MS);
  };
  arm();
  child.stdout.on("data", (b) => { tap += b; process.stdout.write(b); if (!stalled) arm(); });
  code = await new Promise((r) => child.on("close", r));
  clearTimeout(idle);
  killGroup(); // whatever a test file left running
}

const total = (name) => Number(new RegExp(`^# ${name} (\\d+)$`, "m").exec(tap)?.[1] ?? NaN);
const counts = { tests: total("tests"), pass: total("pass"), fail: total("fail"), cancelled: total("cancelled"), skipped: total("skipped"), todo: total("todo") };
const skips = [...tap.matchAll(/^\s*ok \d+ - (.*?) # SKIP\s*(.*)$/gm)].map((m) => ({ name: m[1], reason: m[2].trim() }));
// Node reports a stopped test as cancelled or failed depending on where the limit hit; either fails, and the name is listed here, as is each
// test file the watchdog killed (the runner reports it with that signal).
const timedOut = [];
let last = "";
for (let name = "", lines = tap.split("\n"), i = 0; i < lines.length; i++) {
  const m = /^\s*(?:not )?ok \d+ - (.*)$/.exec(lines[i]);
  if (m) last = name = m[1];
  else if (/^\s*failureType: 'testTimeoutFailure'$/.test(lines[i]) || (stalled && /^\s*signal: 'SIGKILL'$/.test(lines[i]))) timedOut.push(name);
}
const allowed = (reason) => policy.allowedSkips.some((a) => reason === a.reason) || (allowDbSkip && DB_SKIP.test(reason));
const problems = [];
if (Object.values(counts).some(Number.isNaN)) problems.push("could not read the test summary (did the runner crash?)");
if (counts.fail > 0) problems.push(`${counts.fail} failed`);
if (counts.cancelled > 0) problems.push(`${counts.cancelled} cancelled`);
for (const t of timedOut) problems.push(`timed out after ${timeout ?? "the runner's limit"} ms: "${t}"`);
for (const k of killed) problems.push(`stopped by the watchdog after ${Number(timeout) + GRACE_MS} ms without output (--test-timeout ${timeout} + ${GRACE_MS} grace): "${k}"`);
if (stalled) problems.push(`no test output for ${Number(timeout) + GRACE_MS} ms: the gate stopped the run (last test reported: "${last || "none"}")`);
if (counts.todo > 0) problems.push(`${counts.todo} marked todo`);
if (counts.tests < minTests) problems.push(`only ${counts.tests} tests ran; at least ${minTests} are expected (${files ? "--min" : "ci/test-policy.json"})`);
const bad = skips.filter((s) => !allowed(s.reason));
for (const s of bad) problems.push(`skipped without an allowed reason: "${s.name}" (${s.reason || "no reason given"})`);
if (skips.length !== counts.skipped) problems.push(`summary says ${counts.skipped} skipped but ${skips.length} skip lines were found`);
if (code !== 0 && !problems.length) problems.push(`the test runner exited with ${code}`);

console.log(`\ntest-gate: ${counts.tests} tests, ${counts.pass} passed, ${counts.fail} failed, ${counts.cancelled} cancelled, ${counts.skipped} skipped (${skips.length - bad.length} allowed)`);
if (problems.length) {
  console.error(`test-gate: FAILED\n  - ${problems.join("\n  - ")}`);
  process.exit(1);
}
console.log("test-gate: OK");
