// Experimental surfaces are demo-only: a customer deployment (TEND_DEMO=0) cannot reach them. src/lib/experimental.ts.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { experimentalEnabled } from "./experimental.ts";

const ROUTES = ["(next)/sanctuary", "(next)/reflections", "(next)/research", "(next)/labs", "(next)/check-ins", "prototype"];

test("the experimental surfaces are on only while the demo is on", () => {
  const was = process.env.TEND_DEMO;
  try {
    process.env.TEND_DEMO = "0";
    assert.equal(experimentalEnabled(), false);
    delete process.env.TEND_DEMO;
    assert.equal(experimentalEnabled(), true);
  } finally {
    if (was === undefined) delete process.env.TEND_DEMO; else process.env.TEND_DEMO = was;
  }
});

test("every experimental route's layout answers 404 when they are off, and no customer view links to them", () => {
  for (const r of ROUTES) {
    const f = `src/app/${r}/layout.tsx`;
    assert.ok(existsSync(f), `${f} must exist`);
    const s = readFileSync(f, "utf8");
    assert.match(s, /if \(!experimentalEnabled\(\)\) notFound\(\)/, f);
  }
  for (const f of ["src/app/not-found.tsx", "src/app/(next)/settings/view.tsx"]) {
    assert.doesNotMatch(readFileSync(f, "utf8"), /href="\/(sanctuary|labs|reflections|research|prototype|check-ins)/, f);
  }
  assert.doesNotMatch(readFileSync("next.config.ts", "utf8"), /destination: "\/sanctuary"/);
});
