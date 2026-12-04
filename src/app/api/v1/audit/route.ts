import { auditExportPage } from "@/server/audit-export";
import { getDb } from "@/server/db";
import { json, requireOperator, route } from "@/server/http";

/**
 * The caller's workspace events, oldest first, with each row's `hash`, `prevHash` and `chain` version (`?after=<seq>&limit=<n>`; `next` is the
 * cursor for the following page, null at the end), and `head`, the newest event's seq and hash. Admins and owners.
 * Per-row hashes are a consistency check, not a proof of integrity: the chain runs through other workspaces' events, so a customer cannot verify
 * continuity and a rewrite that recomputes one row's hash passes (docs/audit.md, "Customer export").
 */
export const GET = route(async (req) => {
  const db = await getDb();
  const s = await requireOperator(req, db, "manage");
  return json(await auditExportPage(db, s, req.url));
});
