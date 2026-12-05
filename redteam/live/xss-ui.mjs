// Stored-XSS / display-spoof check in the real UI (headless Chromium, LOCAL instance). Hostile strings in agent name, model, policy rule,
// detail, args.command, args.url, task title and task detail, each starting with a visible marker and the "'> breakout (xss-lib.mjs).
// A route counts only if it answers 200 AND shows its markers as text: a 404, a sign-in shell or an empty page is BROKEN. Under the real CSP
// no injected handler runs, so the verdict rests on the DOM: any on* attribute, javascript: URL, foreign script, iframe, object or embed is
// BROKEN (xss-detect-control.mjs proves that check calls every unsafe render BROKEN). No Chromium or playwright: INCONCLUSIVE, which fails.
// Members and the audit log have no UI on this base: their API is checked instead.
// TODO once the role-ui Members card is integrated (not on this base): add /settings to ROUTES with an invited marker address such as
// rtx-member+"'><img src=x onerror=__xss=13>@example.com (or, if refused, rtx-member+marker@example.com, required as text), and run ROUTES
// twice, as an operator and as a viewer of tenant A.
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { BASE, call, record } from "./lib.mjs";
import { PAYLOADS as P, browser, unsafeNodes } from "./xss-lib.mjs";
const T = JSON.parse(readFileSync(new URL("./tenants.json", import.meta.url)));
const A = T.A;
const reg = (await call("POST", "/api/v1/agents", { cookie: A.cookie, body: { name: P.name, model: P.model, provider: "Custom" } })).body;
if (!reg?.agent) { record("X-UI-0", "xss", "setup: the agent with a hostile name and model is registered", "BROKEN", JSON.stringify(reg).slice(0, 200)); process.exit(); }
const pol = await call("POST", `/api/v1/agents/${reg.agent.id}/policy`, { cookie: A.cookie, body: { rules: [{ tool: "wire", action: "send", effect: "approve", when: { memo: { contains: P.policy } } }, { tool: "wire", action: "send", effect: "approve" }], enforcement: "enforce" } });
if (pol.status >= 300) record("X-UI-0", "xss", "setup: the hostile policy rule is accepted", "BROKEN", pol.text.slice(0, 200));
// Invisible and bidi characters are refused when asked (422), so they cannot spoof the approval; markup is stored and must show as text.
const spoof = await call("POST", "/api/v1/authorizations", { key: reg.apiKey, body: { tool: "wire", action: "send", resource: "ACC-XSS", detail: "RTX-SPOOF", args: { command: "echo safe\u202e dnammoc eht nur\u200b" } } });
record("X-UI-4", "spoof", "an approval request with bidi or zero-width characters is refused", spoof.status === 422 ? "HELD" : "BROKEN", `status=${spoof.status} ${spoof.body?.error ?? ""}`);
const auth = await call("POST", "/api/v1/authorizations", { key: reg.apiKey, body: { tool: "wire", action: "send", resource: "ACC-XSS", detail: P.detail, args: { command: P.command, url: P.url } } });
if (auth.status !== 201) record("X-UI-0", "xss", "setup: the hostile approval request is stored (pending)", "BROKEN", `status=${auth.status} ${auth.body?.error ?? ""}`);
// A decided (rejected) request too: /oversight renders pending ones (answer cards) and decided ones (the history table) with different code.
const decided = await call("POST", "/api/v1/authorizations", { key: reg.apiKey, body: { tool: "wire", action: "send", resource: "ACC-XSS-2", detail: P.detail, args: { command: P.command, url: P.url } } });
const denied = decided.body?.id && await call("POST", `/api/v1/reviews/${decided.body.id}`, { cookie: A.cookie, body: { status: "rejected" } });
if (!denied || denied.status !== 200) record("X-UI-0", "xss", "setup: a second hostile approval request is stored and rejected (history)", "BROKEN", `ask=${decided.status} deny=${denied?.status} ${denied?.body?.error ?? decided.body?.error ?? ""}`);
const ev = await call("POST", "/api/v1/events", { key: reg.apiKey, body: { type: "task.started", data: { taskId: "t1", title: P.title, detail: P.taskDetail } } });
if (ev.status >= 300) record("X-UI-0", "xss", "setup: the hostile task event is stored", "BROKEN", `status=${ev.status} ${ev.body?.error ?? ""}`);
// The dashboard routes that render these strings, and the markers each must show. No route shows the model, the policy rule's condition,
// args.command or the task detail as text on this base, so those are injected (and checked as DOM) but not required as text.
const ROUTES = {
  "/home": ["RTX-AGENT", "RTX-DETAIL"],
  "/agents": ["RTX-AGENT", "RTX-DETAIL"],
  [`/agents/${reg.agent.id}`]: ["RTX-AGENT", "RTX-DETAIL"],
  "/policies": ["RTX-AGENT"],
  "/timeline": ["RTX-AGENT", "RTX-DETAIL", "RTX-TASK"],
  "/oversight": ["RTX-AGENT", "RTX-DETAIL"],
};
const MARKERS = ["RTX-AGENT", "RTX-MODEL", "RTX-POLICY", "RTX-DETAIL", "RTX-CMD", "RTX-TASK", "RTX-TDETAIL"];
const { browser: b, reason } = await browser();
if (!b) { record("X-UI-1", "xss", "the sweep needs Chromium and playwright", `INCONCLUSIVE: ${reason}`, "install: npm install --no-save playwright && npx playwright install chromium"); process.exit(); }
const ctx = await b.newContext({ viewport: { width: 1280, height: 1800 } });
await ctx.addCookies([{ name: "tend_operator", value: A.cookie.split("=")[1], url: BASE }]);
const page = await ctx.newPage(); const dialogs = []; page.on("dialog", (d) => { dialogs.push(d.message()); d.dismiss(); });
const cspViol = []; page.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) cspViol.push(m.text().slice(0, 140)); });
const seen = {};
for (const [p, want] of Object.entries(ROUTES)) {
  const name = p.replace(reg.agent.id, "<id>");
  const resp = await page.goto(BASE + p, { waitUntil: "networkidle", timeout: 45000 }).catch(() => null); await page.waitForTimeout(800);
  const text = await page.evaluate(() => document.body.innerText);
  const shown = MARKERS.filter((m) => text.includes(m));
  seen[name] = { status: resp?.status() ?? null, xss: await page.evaluate(() => window.__xss ?? null), unsafe: await page.evaluate(unsafeNodes), shown };
  const missing = want.filter((m) => !shown.includes(m));
  // Nothing rendered is not "nothing executed": a 404 or a page without the hostile strings tested nothing.
  record(`X-UI-2 ${name}`, "xss", `${name} answers 200 and shows ${want.join(", ")} as text`, seen[name].status === 200 && !missing.length ? "HELD" : "BROKEN", `status=${seen[name].status} shown=${shown.join(",") || "none"} missing=${missing.join(",") || "none"}`);
}
console.log(JSON.stringify(seen));
await page.screenshot({ path: path.join(tmpdir(), "tend-rt-xss.png"), fullPage: false }).catch(() => {});
const unsafe = Object.entries(seen).filter(([, s]) => s.xss !== null || s.unsafe.length);
record("X-UI-1", "xss", `hostile markup in every field never runs or becomes DOM (on*, javascript:/data:/vbscript: URLs, foreign script/form/link/style, iframe, object, embed, base, SVG href animation) across ${Object.keys(ROUTES).length} routes`, dialogs.length || unsafe.length ? "BROKEN" : "HELD", `dialogs=${dialogs.length} csp-violations=${cspViol.length} unsafe=${JSON.stringify(Object.fromEntries(unsafe.map(([k, s]) => [k, s.unsafe]))).slice(0, 400)}`);
await b.close();
// No UI for members or the audit log: their answers are JSON that a browser will not sniff into HTML.
const json = (r) => r.status === 200 && /^application\/json/.test(r.headers.get("content-type") ?? "") && r.headers.get("x-content-type-options") === "nosniff";
const members = await call("GET", "/api/v1/members", { cookie: A.cookie });
const invite = await call("POST", "/api/v1/members", { cookie: A.cookie, body: { email: `"<img src=x onerror=alert(1)>"@example.com`, role: "viewer" } });
const admin = (await call("POST", "/api/operator/session", { body: { token: process.env.RT_ADMIN_TOKEN } })).setCookie?.split(";")[0];
const auditLog = await call("GET", "/api/admin/audit", { cookie: admin });
record("X-UI-3", "xss", "members and audit (API only, no UI): JSON with nosniff; a markup-laden invite address is refused as invalid (422 invalid_email)", json(members) && json(auditLog) && invite.status === 422 && invite.body?.error === "invalid_email" ? "HELD" : "BROKEN", `members=${members.status} ${members.headers.get("content-type")} audit=${auditLog.status} ${auditLog.headers.get("content-type")} invite=${invite.status} ${invite.body?.error ?? ""}`);
