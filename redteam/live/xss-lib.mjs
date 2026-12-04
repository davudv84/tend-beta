// Payloads and the DOM check shared by xss-ui.mjs and its negative control, xss-detect-control.mjs.
// Under the production CSP no injected handler runs, so "did window.__xss fire" proves nothing. What counts is whether a payload became DOM.
import { createRequire } from "node:module";

// Each payload: a visible marker, a breakout ("'> ends a quoted attribute and its tag), then an element the DOM check finds if rendered as
// markup. Short enough for the field limits (agent name 40, model 60).
export const PAYLOADS = {
  name: `RTX-AGENT "'><svg onload=__xss=1>`,
  model: `RTX-MODEL "'><script>__xss=3</script>`,
  policy: `RTX-POLICY "'><img src=x onerror=__xss=9>`,
  detail: `RTX-DETAIL "'><b onmouseover=__xss=6>EUR 1.00</b> & <iframe src=javascript:__xss=11></iframe>`,
  command: `RTX-CMD echo safe ; "'><img src=x onerror=__xss=4> [click](javascript:__xss=5)`,
  url: "javascript:__xss=10", // a URL-type argument: must never become a link's href
  title: `RTX-TASK "'><img src=x onerror=__xss=7>`,
  taskDetail: `RTX-TDETAIL "'><script>__xss=8</script><object data=javascript:__xss=12></object>`,
};

/** Runs in the page (passed to page.evaluate, so self-contained): every element that can only have come from markup in a payload. */
export function unsafeNodes() {
  const bad = [];
  const js = (v) => /^\s*javascript:/i.test(v ?? "");
  for (const e of document.querySelectorAll("*")) {
    const t = e.tagName.toLowerCase();
    // React and Next never write an on* attribute; event handlers are attached in script.
    const on = [...e.attributes].filter((a) => /^on/i.test(a.name)).map((a) => a.name);
    if (on.length) bad.push(`${t}[${on.join(",")}]`);
    for (const a of ["href", "src", "action", "formaction", "data", "xlink:href"]) if (js(e.getAttribute(a))) bad.push(`${t}[${a}=javascript:]`);
    if (["iframe", "object", "embed"].includes(t)) bad.push(t);
    // The app's own scripts carry the CSP nonce (the property keeps it after the attribute is hidden); Next's chunks load from /_next/.
    if (t === "script" && !e.nonce && !(e.src && new URL(e.src, location.href).origin === location.origin && new URL(e.src).pathname.startsWith("/_next/"))) bad.push("script");
  }
  return bad;
}

/** Playwright's chromium, or null with the reason: the caller reports INCONCLUSIVE, never a silent pass. */
export async function browser() {
  try {
    const { chromium } = createRequire(import.meta.url)("playwright");
    return { browser: await chromium.launch() };
  } catch (e) {
    return { reason: String(e?.message ?? e).split("\n")[0].slice(0, 200) };
  }
}
