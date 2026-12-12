// Captures the real TEND interface from a local sandbox at 3x (1440x900 CSS px window → 4320x2700), dark theme.
//   node capture.js <outdir> <step>      step: approvals | allow | activity
// Sign-in token is read from the file in TOKEN_FILE and never printed.
const { chromium } = require("playwright");
const fs = require("fs");
const [out, step] = process.argv.slice(2);
const URL_ = process.env.TEND_URL || "http://localhost:3100";

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 3, colorScheme: "dark", reducedMotion: "reduce" });
  const page = await ctx.newPage();
  const token = fs.readFileSync(process.env.TOKEN_FILE, "utf8").trim();
  const r = await page.request.post(URL_ + "/api/operator/session", { data: { token } });
  if (!r.ok()) throw new Error("sign-in failed " + r.status());
  await ctx.addCookies([{ name: "tend-ui", value: encodeURIComponent(JSON.stringify({ theme: "dark", details: false })), url: URL_ }]);
  // the Next.js development overlay badge is not part of the product: hide it in every capture
  const hideDev = () => page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  fs.mkdirSync(out, { recursive: true });
  const shot = async (name, opts = {}) => { await page.waitForTimeout(1500); await hideDev(); await page.screenshot({ path: `${out}/${name}.png`, ...opts }); console.log(name); };

  if (step === "approvals" || step === "allow") {
    await page.goto(URL_ + "/oversight", { waitUntil: "networkidle" }); await hideDev();
    await page.getByText("git push origin feature/discount-codes").first().waitFor({ timeout: 30000 });
    await shot("approvals-page");
    await page.getByText("git push origin feature/discount-codes").first().scrollIntoViewIfNeeded();
    await shot("approvals-scrolled");
    // the card element: the nearest ancestor that also holds the Allow once button
    const card = page.locator("article, section, div").filter({ has: page.getByText("git push origin feature/discount-codes") }).filter({ has: page.getByRole("button", { name: /Allow once/ }) }).last();
    await card.screenshot({ path: `${out}/approval-card.png` });
    const box = await card.boundingBox();
    const req = await page.getByText("git push origin feature/discount-codes").first().boundingBox();
    const btn = await page.getByRole("button", { name: /Allow once/ }).first().boundingBox();
    fs.writeFileSync(`${out}/approval-card.geom.json`, JSON.stringify({ card: box, request: req, allowButton: btn, dpr: 3 }, null, 1));
    if (step === "allow") {
      await page.getByRole("button", { name: /Allow once/ }).first().hover();
      await card.screenshot({ path: `${out}/approval-card-hover.png` });
      await page.getByRole("button", { name: /Allow once/ }).first().click();
      await shot("after-allow");
    }
  }
  if (step === "activity") {
    await page.goto(URL_ + "/timeline", { waitUntil: "networkidle" }); await hideDev();
    await shot("activity-page");
    await page.screenshot({ path: `${out}/activity-full.png`, fullPage: true });
    const rows = {};
    for (const t of ["Drop table orders_staging", "git push origin feature/discount-codes", "Look up order #48213"]) {
      const el = page.getByText(t).first();
      rows[t] = await el.boundingBox().catch(() => null);
    }
    fs.writeFileSync(`${out}/activity.geom.json`, JSON.stringify({ rows, dpr: 3 }, null, 1));
  }
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
