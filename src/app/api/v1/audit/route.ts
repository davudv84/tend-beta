import { exportWorkspaceAudit } from "@/server/audit-chain";
import { getDb } from "@/server/db";
import { HttpError, json, limit, requireOperator, route } from "@/server/http";

const MAX_PAGE = 500;

/**
 * The caller's workspace events, oldest first, with each row's `hash`, `prevHash` and `chain` version so the customer can recompute the hashes
 * (`?after=<seq>&limit=<n>`; `next` is the cursor for the following page, null at the end), and `head`, a checkpoint (seq + hash) to keep.
 * Admins and owners. Per-row hashes and the head checkpoint are verifiable by the customer; continuity through other workspaces' events is not
 * (docs/audit.md, "Customer export").
 */
export const GET = route(async (req) => {
  const db = await getDb();
  const s = await requireOperator(req, db, "manage");
  await limit(db, `audit-export:${s.id}`, 30);
  const p = new URL(req.url).searchParams;
  const num = (k: string, dflt: number) => {
    const v = p.get(k);
    if (v === null) return dflt;
    if (!/^[0-9]{1,15}$/.test(v)) throw new HttpError(400, `invalid_${k}`, `${k} must be a non-negative integer.`);
    return Number(v);
  };
  const size = num("limit", 100);
  if (size < 1 || size > MAX_PAGE) throw new HttpError(400, "invalid_limit", `limit must be 1 to ${MAX_PAGE}.`);
  return json(await exportWorkspaceAudit(db, s.workspace, num("after", 0), size));
});
