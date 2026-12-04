// The UI hides controls the member's role lacks, from the session's `allowed` list (src/lib/can.ts, src/ui/use-can.ts). The server still decides.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { can, canApprove } from "./can.ts";

const VIEWER = { allowed: ["view", "self"] }, OWNER = { allowed: ["view", "self", "operate", "manage", "members"] };

test("a viewer session may not operate, manage or handle members; an owner may", () => {
  for (const n of ["operate", "manage", "members"] as const) {
    assert.equal(can(VIEWER, n), false, n);
    assert.equal(can(OWNER, n), true, n);
  }
  assert.equal(can(VIEWER, "view"), true);
});

test("without `allowed` (an older server, the admin token) nothing is hidden: the server decides", () => {
  for (const v of [{}, null, undefined, { allowed: "x" }]) assert.equal(can(v, "manage"), true);
});

// Each control the server gates with a need must read the role through a variable declared as useCan("need"), and the control's own line must
// use that variable (comments stripped, so a left-over comment proves nothing). [file, need, variable, the control's line].
const GATES: [string, string, string, RegExp][] = [
  ["src/components/authorizations.tsx", "operate", "canAct", /if \(!canAct\) return/],
  ["src/components/review.tsx", "operate", "canAct", /if \(!canAct\) return/],
  ["src/components/agent-callout.tsx", "operate", "canAct", /Gated allowed=\{canAct && !unavailable\}/],
  ["src/components/intro.tsx", "operate", "canAct", /body\(pending, !canAct\)/],
  ["src/components/notification-center.tsx", "operate", "canAct", /if \(!canAct \|\| !allowed\) return null/],
  ["src/app/(next)/oversight/view.tsx", "operate", "canChange", /Gated allowed=\{canChange\}/],
  ["src/app/(next)/agents/[id]/view.tsx", "operate", "canChange", /Gated allowed=\{canChange\}/],
  ["src/app/(next)/verification/view.tsx", "operate", "canAct", /if \(!canAct\) return/],
  ["src/app/(next)/home/view.tsx", "operate", "canRun", /ready && canRun\)/],
  ["src/app/(next)/check-ins/new/view.tsx", "operate", "canAct", /Gated allowed=\{canAct && !connected\}/],
  ["src/components/connected-agents.tsx", "manage", "canChange", /Gated allowed=\{canChange\}/],
  ["src/components/tool-permissions.tsx", "manage", "canEdit", /<fieldset disabled=\{!canEdit\}/],
  ["src/app/(next)/connect/view.tsx", "manage", "canAct", /if \(!canAct\)/],
  ["src/app/(next)/connect/assistant/view.tsx", "manage", "canAct", /if \(!canAct\) return/],
  ["src/app/(next)/agents/view.tsx", "manage", "canManage", /canManage && <Link href="\/connect"/],
  ["src/app/(next)/integrations/view.tsx", "manage", "canAct", /canAct && <SampleAgent/],
  ["src/components/members.tsx", "members", "allowed", /if \(!allowed \|\|/],
];
// Left on `canAct` on purpose, with the need the server enforces: policies/view.tsx (reading a policy needs `view`; editing is gated in
// tool-permissions.tsx), settings/view.tsx (sessions and two-step need `self`; the members card gates itself).
const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|\s)\/\/.*$/gm, "$1");
test("every gated control uses a variable declared as useCan(need), on the control's own line", () => {
  for (const [f, need, v, line] of GATES) {
    const src = strip(readFileSync(f, "utf8"));
    assert.match(src, new RegExp(`const ${v} = useCan\\("${need}"\\)`), `${f}: ${v} must be useCan("${need}")`);
    assert.match(src, line, `${f}: the control's line must use ${v}`);
    for (const d of src.match(new RegExp(`const ${v} = [^\\n]*`, "g")) ?? []) assert.match(d, new RegExp(`useCan\\("${need}"\\)`), `${f}: every declaration of ${v} must be useCan("${need}"), got: ${d}`);
  }
});

test("an operator can reject but not approve a review that grants a permission; an admin can do both", () => {
  const OPERATOR = { allowed: ["view", "self", "operate"] }, ADMIN = { allowed: ["view", "self", "operate", "manage", "members"] };
  assert.equal(canApprove(OPERATOR, true), false);
  assert.equal(canApprove(OPERATOR, false), true);
  assert.equal(canApprove(ADMIN, true), true);
  assert.equal(canApprove(undefined, true), true, "no `allowed`: the server decides");
  assert.equal(can(OPERATOR, "operate"), true, "reject stays available");
  const src = readFileSync("src/components/review.tsx", "utf8");
  assert.match(src, /canApprove\(viewer, !!permission\)\n?\s*\? <Button[^\n]*r9\.approve/, "the approve button sits behind canApprove");
  assert.match(src, /r9\.reject\}/, "reject is not gated by it");
});
