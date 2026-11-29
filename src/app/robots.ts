import type { MetadataRoute } from "next";
import { config } from "../server/config.ts"; // relative, so the node test runner can load this file (no "@/" alias there)
import { siteOnly } from "../lib/site-only.ts";

// Rendered per request: TEND_SITE_ONLY is read at runtime, not frozen into the build.
export const dynamic = "force-dynamic";

/** Search engines may read the public site; the app, its API and the account screens are left out (they need a sign-in anyway). */
export default function robots(): MetadataRoute.Robots {
  // The public showcase must not be indexed: block everything, no sitemap.
  if (siteOnly()) return { rules: { userAgent: "*", disallow: "/" } };
  const app = ["/api/", "/account/", "/home", "/agents", "/oversight", "/timeline", "/policies", "/verification", "/settings", "/connect", "/integrations",
    "/developers", "/labs", "/admin", "/operator", "/check-ins", "/reflections", "/research", "/sanctuary", "/welcome", "/prototype"];
  return { rules: { userAgent: "*", allow: "/", disallow: app }, ...(config.appUrl && { sitemap: `${config.appUrl}/sitemap.xml` }) };
}
