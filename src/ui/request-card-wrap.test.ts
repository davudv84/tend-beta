// Q3: a 3000-character unbroken argument must wrap inside the approval card, not widen the page. `break-words` (overflow-wrap:break-word)
// does not shrink min-content, so the grid track grew to the text; only `overflow-wrap:anywhere` and a minmax(0,1fr) track keep it in.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("approval card text wraps anywhere and the list track can shrink", () => {
  const view = readFileSync("src/ui/request-card-view.tsx", "utf8");
  assert.doesNotMatch(view, /break-words whitespace-pre-wrap/);
  for (const re of [/<pre className="[^"]*\[overflow-wrap:anywhere\]/, /<blockquote className=\{`[^`]*\[overflow-wrap:anywhere\]/, /<h3 [^>]*\[overflow-wrap:anywhere\]/]) assert.match(view, re);
  assert.match(readFileSync("src/app/(next)/oversight/view.tsx", "utf8"), /<ul className="mt-4 grid grid-cols-\[minmax\(0,1fr\)\] gap-4">\{queue\.waiting/);
});
