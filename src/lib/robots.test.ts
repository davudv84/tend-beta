import test from "node:test";
import assert from "node:assert/strict";
import robots from "../app/robots.ts";

function withSiteOnly<T>(value: string | undefined, fn: () => T): T {
  const prev = process.env.TEND_SITE_ONLY;
  if (value === undefined) delete process.env.TEND_SITE_ONLY; else process.env.TEND_SITE_ONLY = value;
  try { return fn(); } finally { if (prev === undefined) delete process.env.TEND_SITE_ONLY; else process.env.TEND_SITE_ONLY = prev; }
}

test("site-only mode disallows everything and lists no sitemap", () => {
  const r = withSiteOnly("1", robots);
  assert.deepEqual(r.rules, { userAgent: "*", disallow: "/" });
  assert.equal(r.sitemap, undefined);
});

test("normal mode keeps allow / and the app disallow list", () => {
  const r = withSiteOnly(undefined, robots);
  const rule = r.rules as { allow: string; disallow: string[] };
  assert.equal(rule.allow, "/");
  assert.ok(rule.disallow.includes("/api/") && rule.disallow.includes("/home"));
});
