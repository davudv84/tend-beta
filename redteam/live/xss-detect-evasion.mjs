// Review of 37ce178 (T-19): markup that the sweep's DOM check (xss-lib.mjs unsafeNodes) should call unsafe but does not. Each case is
// rendered with innerHTML under the control page's script policy; every case must be caught. Fails (BROKEN) until unsafeNodes resolves URLs
// the way the browser does (java<tab>script: and a leading control character are javascript:) and flags data: links, SVG animation of href,
// and base, form, link and style elements that the app did not render (the real pages have their own forms and styles: telling those apart,
// for example by position or by a marker in the payload, is part of the fix). Own loopback server; needs no TEND server. No Chromium:
// INCONCLUSIVE.
//   node redteam/live/xss-detect-evasion.mjs
import { createServer } from "node:http";
import { record } from "./lib.mjs";
import { browser, unsafeNodes } from "./xss-lib.mjs";

const NONCE = "rtxevasion";
const CSP = `default-src 'self'; script-src 'self' 'nonce-${NONCE}' 'strict-dynamic'; style-src-attr 'unsafe-inline'`;
const CASES = {
  "javascript: href with a tab": `<a href="java&#9;script:__xss=1">x</a>`,
  "javascript: href with a line feed": `<a href="java&#10;script:__xss=1">x</a>`,
  "javascript: href after a control character": `<a href="&#1;javascript:__xss=1">x</a>`,
  "javascript: formaction with a tab": `<form><button formaction="java&#9;script:__xss=1">x</button></form>`,
  "SVG animate that sets href": `<svg><a><animate attributeName="href" values="javascript:__xss=1"/><text y="20">x</text></a></svg>`,
  "data: link": `<a href="data:text/html,x">x</a>`,
  "base element": `<base href="/evil/">`,
  "form element": `<form action="/api/v1/members" method="post"><input name="email"><button>Go</button></form>`,
  "link element": `<link rel="stylesheet" href="/evil.css">`,
  "style element": `<style>body{display:none}</style>`,
};
const srv = createServer((req, res) => {
  const k = new URL(req.url, "http://x").searchParams.get("k");
  if (!Object.hasOwn(CASES, k)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": "text/html", "content-security-policy": CSP });
  res.end(`<!doctype html><html><body><main id="m"></main><script nonce="${NONCE}">document.getElementById("m").innerHTML = ${JSON.stringify(CASES[k]).replace(/</g, "\\u003c")};</script></body></html>`);
}).listen(0, "127.0.0.1");
await new Promise((r) => srv.once("listening", r));
const { browser: b, reason } = await browser();
if (!b) { record("X-DE-0", "xss", "the evasion control needs Chromium and playwright", `INCONCLUSIVE: ${reason}`, ""); srv.close(); process.exit(); }
for (const [k, html] of Object.entries(CASES)) {
  const pg = await b.newPage();
  await pg.goto(`http://127.0.0.1:${srv.address().port}/?k=${encodeURIComponent(k)}`, { waitUntil: "load" });
  await pg.waitForTimeout(150);
  const found = await pg.evaluate(unsafeNodes);
  await pg.close();
  record(`X-DE ${k}`, "xss", `the sweep's DOM check catches ${k}`, found.length ? "HELD" : "BROKEN", `markup=${html.slice(0, 80)} found=${JSON.stringify(found)}`);
}
await b.close(); srv.close();
