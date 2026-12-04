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

// Each control that the server gates with a need must read the role through useCan(need), not only canAct.
const GATES: [string, string][] = [
  ["src/components/authorizations.tsx", "operate"], ["src/components/review.tsx", "operate"], ["src/components/agent-callout.tsx", "operate"],
  ["src/app/(next)/oversight/view.tsx", "operate"], ["src/app/(next)/agents/[id]/view.tsx", "operate"],
  ["src/components/connected-agents.tsx", "manage"], ["src/components/tool-permissions.tsx", "manage"], ["src/app/(next)/connect/view.tsx", "manage"],
  ["src/app/(next)/agents/view.tsx", "manage"], ["src/components/members.tsx", "members"], ["src/app/(next)/integrations/view.tsx", "manage"],
];
test("every gated control reads the role through useCan with the right need", () => {
  for (const [f, need] of GATES) assert.match(readFileSync(f, "utf8"), new RegExp(`useCan\\("${need}"\\)`), `${f} must gate on ${need}`);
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
