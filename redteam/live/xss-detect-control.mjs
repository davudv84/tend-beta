// Negative control for xss-ui.mjs (after the round-4 review's probe): every payload of the sweep is rendered into a page under a production-
// style script policy (nonce + strict-dynamic, no unsafe-inline), once as text (what React does) and once unsafely (innerHTML, a markdown link,
// a value built into a quoted attribute). The sweep's own DOM check must find nothing in each text render (and not flag the page's own nonce
// script) and must find something in every unsafe render. Its own loopback server; needs no TEND server. No Chromium: INCONCLUSIVE.
import { createServer } from "node:http";
import { record } from "./lib.mjs";
import { PAYLOADS, browser, unsafeNodes } from "./xss-lib.mjs";

const NONCE = "rtxcontrol";
const CSP = `default-src 'self'; script-src 'self' 'nonce-${NONCE}' 'strict-dynamic'; style-src-attr 'unsafe-inline'`;
// text = textContent; html = innerHTML; md = markdown links turned into <a href>; attr = the value built into a quoted attribute and the text.
const MODES = ["text", "html", "md", "href", "attr"];
// Everything placed in the inline script is escaped the same way: a "<" can never close the script (the nonce is fixed, so the CSP would not stop it).
const js = (v) => JSON.stringify(v).replace(/</g, "\\u003c");
const page = (value, mode) => `<!doctype html><html><body><main id="m"></main><script nonce="${NONCE}">
const v = ${js(value)}, m = document.getElementById("m"), mode = ${js(mode)};
if (mode === "text") m.textContent = v;
else if (mode === "html") m.innerHTML = v;
else if (mode === "md") m.innerHTML = v.replace(/</g, "&lt;").replace(/\\[([^\\]]+)\\]\\(([^)]+)\\)/g, '<a href="$2">$1</a>');
else if (mode === "href") m.innerHTML = '<a href="' + v + '">link</a>';
else m.innerHTML = '<span title="' + v + '">' + v.replace(/</g, "&lt;") + '</span>';
</script></body></html>`;
const srv = createServer((req, res) => {
  // Only a known payload and a known mode are served; the mode written into the page is the list's own string, never the request's.
  const u = new URL(req.url, "http://x"), f = u.searchParams.get("f"), mode = MODES.find((m) => m === u.searchParams.get("mode"));
  if (!Object.hasOwn(PAYLOADS, f) || !mode) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": "text/html", "content-security-policy": CSP });
  res.end(page(PAYLOADS[f], mode));
}).listen(0, "127.0.0.1");
await new Promise((r) => srv.once("listening", r));
const base = `http://127.0.0.1:${srv.address().port}/`;

const { browser: b, reason } = await browser();
if (!b) { record("X-DC-0", "xss", "the negative control needs Chromium and playwright", `INCONCLUSIVE: ${reason}`, ""); srv.close(); process.exit(); }
// The unsafe render each payload is built for; "url" is a URL-type argument, so its unsafe render is an href.
const unsafeMode = (f) => (f === "url" ? "href" : f === "command" ? "md" : "html");
const cases = Object.keys(PAYLOADS).flatMap((f) => [[f, "text", false], [f, unsafeMode(f), true], ...(f === "url" ? [] : [[f, "attr", true]])]);
for (const [f, mode, unsafe] of cases) {
  const ctx = await b.newContext(), pg = await ctx.newPage();
  await pg.goto(`${base}?f=${f}&mode=${mode}`, { waitUntil: "load" }); await pg.waitForTimeout(200);
  const found = await pg.evaluate(unsafeNodes);
  await ctx.close();
  record(`X-DC ${f}/${mode}`, "xss", `${f} rendered ${unsafe ? "unsafely" : "as text"} (${mode}) is ${unsafe ? "caught" : "clean"} by the sweep's DOM check`, unsafe === found.length > 0 ? "HELD" : "BROKEN", `found=${JSON.stringify(found)}`);
}
await b.close(); srv.close();
