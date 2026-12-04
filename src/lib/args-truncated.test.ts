// SF-15: when the server left something out of an approval's arguments it sets `argsTruncated`; the approval screen must say so, and must
// read the field defensively (absent on older servers and when nothing was cut).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { applyEvents, emptyProjection, type WireEvent } from "./projection.ts";

const ev = (data: Record<string, unknown>): WireEvent => ({ seq: 1, id: "e1", agentId: "a1", type: "authorization.requested", at: 1, actor: "agent", data: { tool: "shell", action: "run", authorizationId: "au1", argsText: "path: /tmp", ...data } });
const auth = (data: Record<string, unknown>) => applyEvents(emptyProjection(), [ev(data)]).authorizations[0];

test("argsTruncated reaches the authorization only when it is exactly true", () => {
  assert.equal(auth({ argsTruncated: true }).argsTruncated, true);
  for (const v of [undefined, false, "true", 1, null]) assert.equal(auth({ argsTruncated: v }).argsTruncated, undefined, String(v));
});

test("the approval card shows the shortened note, and not unconditionally", () => {
  const src = readFileSync("src/ui/request-card.tsx", "utf8");
  assert.match(src, /auth\.argsTruncated && \{ note: h\.argsTruncated \}/);
  assert.match(readFileSync("src/ui/request-card-view.tsx", "utf8"), /\{args\.note && <p role="note"/);
});
