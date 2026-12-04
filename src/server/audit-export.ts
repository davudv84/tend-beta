// The logic of GET /api/v1/audit, kept out of the route file so it can be tested: the page parameters, the rate limit, the export.
import { exportWorkspaceAudit } from "./audit-chain.ts";
import type { Q } from "./db.ts";
import { HttpError, limit } from "./http.ts";
import type { Session } from "./session.ts";

export const AUDIT_EXPORT_MAX_PAGE = 500;
export const AUDIT_EXPORTS_PER_MINUTE = 30;

/** `s` has passed requireOperator(…, "manage"). The limit is per account, not per session: sessions are free to open. */
export async function auditExportPage(db: Q, s: Pick<Session, "userId" | "workspace">, url: string) {
  await limit(db, `audit-export:${s.userId ?? "admin"}`, AUDIT_EXPORTS_PER_MINUTE);
  const p = new URL(url).searchParams;
  const num = (k: string, dflt: number) => {
    const v = p.get(k);
    if (v === null) return dflt;
    if (!/^[0-9]{1,15}$/.test(v)) throw new HttpError(400, `invalid_${k}`, `${k} must be a non-negative integer.`);
    return Number(v);
  };
  const size = num("limit", 100);
  if (size < 1 || size > AUDIT_EXPORT_MAX_PAGE) throw new HttpError(400, "invalid_limit", `limit must be 1 to ${AUDIT_EXPORT_MAX_PAGE}.`);
  return exportWorkspaceAudit(db, s.workspace, num("after", 0), size);
}
