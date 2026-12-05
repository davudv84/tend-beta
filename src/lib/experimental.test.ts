// Experimental surfaces are demo-only: a customer deployment (TEND_DEMO=0) cannot reach them. src/lib/experimental.ts.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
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

// Every link into a gated page, anywhere in src/ outside the gated routes, must sit behind a real conditional on useExperimental()'s value
// (src/ui/experimental-context.tsx, set by the (next) layout from the server's environment): `experimental &&` or `experimental ?` on the
// link's line or the line before, comments stripped. A customer screen then never links to a 404. Components used only inside the gated routes
// and the files that only define or list the paths are listed with the reason.
const GATED_ONLY = new Set(["src/components/place-panels.tsx", "src/components/landing.tsx", "src/ui/labs-back.tsx"]);
const DEFINES_PATHS = new Set(["src/lib/format.ts" /* eventHref itself */, "src/app/robots.ts" /* the disallow list */]);
const LINK = /["'`]\/(sanctuary|labs|reflections|research|prototype|check-ins)(?=[/?"'`#])|eventHref\(/;
const GATE = /\bexperimental\s*(&&|\?)/;
const GATED_ROUTE = /^src\/app\/(\(next\)\/(sanctuary|labs|reflections|research|check-ins)|prototype)\//;
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|\s)\/\/.*$/gm, "$1");

test("a customer screen links to a gated page only while the gate is open", () => {
  const files = walk("src").map((f) => f.split(path.sep).join("/")).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.startsWith("src/i18n/") && !GATED_ROUTE.test(f) && !GATED_ONLY.has(f) && !DEFINES_PATHS.has(f));
  const found: string[] = [];
  for (const f of files) {
    const text = stripComments(readFileSync(f, "utf8"));
    const lines = text.split("\n");
    lines.forEach((l, i) => {
      if (!LINK.test(l)) return;
      found.push(f);
      assert.match(lines.slice(Math.max(0, i - 1), i + 1).join("\n"), GATE, `${f}:${i + 1} links to a gated page without \`experimental &&\` or \`experimental ?\` on that line or the line before`);
      assert.match(text, /useExperimental\(\)/, `${f} must call useExperimental()`);
    });
  }
  assert.ok(found.length >= 8, `expected the known customer-screen links to be found, got ${found.length}`);
  // The components listed as gated-only really are imported only from gated routes.
  for (const g of GATED_ONLY) {
    const mod = g.replace(/^src\//, "@/").replace(/\.tsx$/, "");
    for (const f of walk("src").map((x) => x.split(path.sep).join("/")).filter((x) => /\.tsx?$/.test(x))) {
      if (!readFileSync(f, "utf8").includes(`"${mod}"`)) continue;
      assert.ok(GATED_ONLY.has(f) || GATED_ROUTE.test(f), `${g} is imported by ${f}, outside the gated routes`);
    }
  }
});
