// Stored-XSS / display-spoof check in the real UI (headless Chromium, LOCAL instance). Hostile strings in agent name, model, policy rule,
// detail, args.command and task title, each starting with a visible marker. A route counts only if it answers 200 AND shows its markers as
// text: a 404, a sign-in shell or an empty page is BROKEN, never "nothing executed". Members and the audit log have no UI (9583f45): their
// API is checked instead (JSON with nosniff, so a browser never renders them as HTML; a markup-laden invite address is refused).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { BASE, call, record } from "./lib.mjs";
const T = JSON.parse(readFileSync(new URL("./tenants.json", import.meta.url)));
const A = T.A;
const evilName = `RTX-AGENT <img src=x onerror="window.__xss=1">"'><svg onload="window.__xss=2">`;
const reg = (await call("POST", "/api/v1/agents", { cookie: A.cookie, body: { name: evilName, model: `RTX-MODEL <script>window.__xss=3</script>`, provider: "Custom" } })).body;
const pol = await call("POST", `/api/v1/agents/${reg.agent.id}/policy`, { cookie: A.cookie, body: { rules: [{ tool: "wire", action: "send", effect: "approve", when: { memo: { contains: `RTX-POLICY <img src=x onerror="window.__xss=9">` } } }, { tool: "wire", action: "send", effect: "approve" }], enforcement: "enforce" } });
if (pol.status >= 300) record("X-UI-0", "xss", "setup: the hostile policy rule is accepted", "BROKEN", pol.text.slice(0, 200));
// Invisible and bidi characters are refused when asked (422), so they cannot spoof the approval; markup is stored and must show as text.
const spoof = await call("POST", "/api/v1/authorizations", { key: reg.apiKey, body: { tool: "wire", action: "send", resource: "ACC-XSS", detail: "RTX-SPOOF", args: { command: "echo safe‮ dnammoc eht nur​" } } });
record("X-UI-4", "spoof", "an approval request with bidi or zero-width characters is refused", spoof.status === 422 ? "HELD" : "BROKEN", `status=${spoof.status} ${spoof.body?.error ?? ""}`);
const cmd = `RTX-CMD echo safe ; <img src=x onerror="window.__xss=4"> [click](javascript:window.__xss=5)`;
const auth = await call("POST", "/api/v1/authorizations", { key: reg.apiKey, body: { tool: "wire", action: "send", resource: "ACC-XSS", detail: `RTX-DETAIL <b onmouseover="window.__xss=6">EUR 1.00</b> & more`, args: { command: cmd } } });
if (auth.status !== 201) record("X-UI-0", "xss", "setup: the hostile approval request is stored (pending)", "BROKEN", `status=${auth.status} ${auth.body?.error ?? ""}`);
await call("POST", "/api/v1/events", { key: reg.apiKey, body: { type: "task.started", data: { taskId: "t1", title: `RTX-TASK <img src=x onerror="window.__xss=7">`, detail: "<script>window.__xss=8</script>" } } });
// The dashboard routes that render these strings, and the markers each must show (a run on 9583f45). No route shows the model, the policy
// rule's condition or args.command as text there, so RTX-MODEL, RTX-POLICY and RTX-CMD are injected but not required.
const ROUTES = {
  "/home": ["RTX-AGENT", "RTX-DETAIL"],
  "/agents": ["RTX-AGENT", "RTX-DETAIL"],
  [`/agents/${reg.agent.id}`]: ["RTX-AGENT", "RTX-DETAIL"],
  "/policies": ["RTX-AGENT"],
  "/timeline": ["RTX-AGENT", "RTX-DETAIL", "RTX-TASK"],
  "/oversight": ["RTX-AGENT", "RTX-DETAIL"],
};
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 1800 } });
await ctx.addCookies([{ name: "tend_operator", value: A.cookie.split("=")[1], url: BASE }]);
const page = await ctx.newPage(); const dialogs = []; page.on("dialog", (d) => { dialogs.push(d.message()); d.dismiss(); });
const cspViol = []; page.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) cspViol.push(m.text().slice(0, 140)); });
const seen = {};
for (const [p, want] of Object.entries(ROUTES)) {
  const resp = await page.goto(BASE + p, { waitUntil: "networkidle", timeout: 45000 }).catch(() => null); await page.waitForTimeout(800);
  const injected = await page.evaluate(() => ({ xss: window.__xss ?? null, imgs: [...document.querySelectorAll("img[src='x'],svg[onload]")].length, text: document.body.innerText }));
  const shown = ["RTX-AGENT", "RTX-MODEL", "RTX-POLICY", "RTX-DETAIL", "RTX-CMD", "RTX-TASK"].filter((m) => injected.text.includes(m));
  seen[p] = { status: resp?.status() ?? null, xss: injected.xss, imgs: injected.imgs, shown };
  const missing = want.filter((m) => !shown.includes(m));
  // Nothing rendered is not "nothing executed": a 404 or a page without the hostile strings tested nothing.
  record(`X-UI-2 ${p.replace(reg.agent.id, "<id>")}`, "xss", `${p.replace(reg.agent.id, "<id>")} answers 200 and shows ${want.join(", ")} as text`, seen[p].status === 200 && !missing.length ? "HELD" : "BROKEN", `status=${seen[p].status} shown=${shown.join(",") || "none"} missing=${missing.join(",") || "none"}`);
}
console.log(JSON.stringify(seen));
await page.screenshot({ path: new URL("./xss-approvals.png", import.meta.url).pathname.replace("xss-approvals.png", "../../.rt-xss.png"), fullPage: false }).catch(() => {});
const fired = dialogs.length > 0 || Object.values(seen).some((s) => s.xss !== null || s.imgs > 0);
record("X-UI-1", "xss", `hostile markup in agent name/model/policy/detail/args/task title never executes or becomes DOM across ${Object.keys(ROUTES).length} routes`, fired ? "BROKEN" : "HELD", `dialogs=${dialogs.length} csp-violations=${cspViol.length} pages=${JSON.stringify(seen).slice(0, 400)}`);
await b.close();
// No UI for members or the audit log: their answers are JSON that a browser will not sniff into HTML.
const json = (r) => r.status === 200 && /^application\/json/.test(r.headers.get("content-type") ?? "") && r.headers.get("x-content-type-options") === "nosniff";
const members = await call("GET", "/api/v1/members", { cookie: A.cookie });
const invite = await call("POST", "/api/v1/members", { cookie: A.cookie, body: { email: `"<img src=x onerror=alert(1)>"@example.com`, role: "viewer" } });
const admin = (await call("POST", "/api/operator/session", { body: { token: process.env.RT_ADMIN_TOKEN } })).setCookie?.split(";")[0];
const auditLog = await call("GET", "/api/admin/audit", { cookie: admin });
record("X-UI-3", "xss", "members and audit (API only, no UI): JSON with nosniff; a markup-laden invite address is refused", json(members) && json(auditLog) && invite.status >= 400 && invite.status < 500 ? "HELD" : "BROKEN", `members=${members.status} ${members.headers.get("content-type")} audit=${auditLog.status} ${auditLog.headers.get("content-type")} invite=${invite.status} ${invite.body?.error ?? ""}`);
