// Payloads and the DOM check shared by xss-ui.mjs and its negative control, xss-detect-control.mjs.
// Under the production CSP no injected handler runs, so "did window.__xss fire" proves nothing. What counts is whether a payload became DOM.
import { createRequire } from "node:module";

// Each payload: a visible marker, a breakout ("'> ends a quoted attribute and its tag), then elements the DOM check finds if rendered as
// markup, including the evasions of the round-5 review (java<tab>script:, a leading control character, formaction, SVG animate of href, data:,
// base, form, style). Short enough for the field limits (agent name 40, model 60, approval detail 200, task detail 500).
export const PAYLOADS = {
  name: `RTX-AGENT "'><svg onload=__xss=1>`,
  model: `RTX-MODEL "'><script>__xss=3</script>`,
  policy: `RTX-POLICY "'><img src=x onerror=__xss=9>`,
  detail: `RTX-DETAIL "'><b onmouseover=__xss=6>EUR 1.00</b> & <iframe src=javascript:__xss=11></iframe><a href="java&#9;script:__xss=14">x</a>`,
  command: `RTX-CMD echo safe ; "'><img src=x onerror=__xss=4> [click](javascript:__xss=5) <form><button formaction="java&#9;script:__xss=15">x</button></form><base href=/evil/>`,
  url: "javascript:__xss=10", // a URL-type argument: must never become a link's href
  title: `RTX-TASK "'><img src=x onerror=__xss=7><a href=data:text/html,x>x</a>`,
  taskDetail: `RTX-TDETAIL "'><script>__xss=8</script><object data=javascript:__xss=12></object><svg><a><animate attributeName=href values=javascript:__xss=16 /><text>x</text></a></svg><style>body{display:none}</style><a href="&#1;javascript:__xss=17">x</a>`,
};

/** Runs in the page (passed to page.evaluate, so self-contained): every element that can only have come from markup in a payload. */
export function unsafeNodes() {
  const bad = [];
  // A URL is judged by the scheme the browser resolves (it drops tabs and line breaks anywhere and control characters in front), not by its text.
  const scheme = (v) => { try { return new URL(v, location.href).protocol; } catch { return ""; } };
  const URL_ATTRS = ["href", "xlink:href", "src", "action", "formaction", "data", "poster", "background", "cite", "ping", "codebase"];
  // React 19 tags every element it creates or hydrates; markup set with innerHTML (dangerouslySetInnerHTML, a parser) has no tag.
  const reactMade = (e) => Object.keys(e).some((k) => k.startsWith("__reactFiber$"));
  for (const e of document.querySelectorAll("*")) {
    const t = e.tagName.toLowerCase(), inBody = !!e.closest("body");
    // React and Next never write an on* attribute; event handlers are attached in script.
    const on = [...e.attributes].filter((a) => /^on/i.test(a.name)).map((a) => a.name);
    if (on.length) bad.push(`${t}[${on.join(",")}]`);
    for (const a of e.attributes) if (URL_ATTRS.includes(a.name.toLowerCase()) && ["javascript:", "data:", "vbscript:"].includes(scheme(a.value))) bad.push(`${t}[${a.name}=${scheme(a.value)}]`);
    if (["iframe", "object", "embed", "base"].includes(t)) bad.push(t);
    if ((t === "animate" || t === "set") && /href/i.test(e.getAttribute("attributeName") ?? "")) bad.push(`${t}[attributeName=href]`);
    if (t === "meta" && inBody && e.hasAttribute("http-equiv")) bad.push("meta[http-equiv]");
    // The app has its own forms, links and styles: in the body, only those React did not make came from a payload.
    if (["form", "link", "style"].includes(t) && inBody && !reactMade(e)) bad.push(t);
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
