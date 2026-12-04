// What the signed-in member's role lets the UI show. The server decides (src/server/rbac.ts needsOf, sent in the session as `allowed`); this
// only hides controls the server would refuse anyway. No role table here. With no `allowed` (an older server, the admin token) the UI behaves as
// before and the server decides.
export type Need = "view" | "self" | "operate" | "manage" | "members";

/** Approving a review that grants a permission needs `manage`; rejecting it only needs `operate` (the server refuses the rest with forbidden_role). */
export const canApprove = (viewer: object | null | undefined, grantsPermission: boolean) => !grantsPermission || can(viewer, "manage");

export function can(viewer: object | null | undefined, need: Need): boolean {
  const allowed = (viewer as { allowed?: readonly string[] } | null | undefined)?.allowed;
  return !Array.isArray(allowed) || allowed.includes(need);
}
