// Experimental surfaces are demo-only: a customer deployment (TEND_DEMO=0) cannot reach them. src/lib/experimental.ts.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { experimentalEnabled } from "./experimental.ts";

const ROUTES = ["(next)/sanctuary", "(next)/reflections", "(next)/research", "(next)/labs", "(next)/check-ins", "prototype"];

test("the experimental surfaces are off unless TEND_EXPERIMENTAL=1; TEND_DEMO alone does not show them", () => {
  const was = { x: process.env.TEND_EXPERIMENTAL, d: process.env.TEND_DEMO };
  const set = (k: string, v: string | undefined) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  try {
    set("TEND_EXPERIMENTAL", undefined); set("TEND_DEMO", undefined);
    assert.equal(experimentalEnabled(), false, "unset");
    set("TEND_DEMO", "1");
    assert.equal(experimentalEnabled(), false, "TEND_DEMO=1 alone");
    for (const v of ["0", "true", ""]) { set("TEND_EXPERIMENTAL", v); assert.equal(experimentalEnabled(), false, `TEND_EXPERIMENTAL=${v}`); }
    set("TEND_EXPERIMENTAL", "1"); set("TEND_DEMO", "0");
    assert.equal(experimentalEnabled(), true);
  } finally {
    set("TEND_EXPERIMENTAL", was.x); set("TEND_DEMO", was.d);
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
