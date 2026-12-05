// Which tenant the database may show to the code running now. Set on the server, from authentication only (a session or an agent key resolved by
// the server), never from anything a client sends. src/server/db.ts turns it into a transaction-scoped PostgreSQL setting (SET LOCAL, so it ends
// with the transaction and cannot leak to the next request on a pooled connection) that the row-level security policies read.
//
//   no context (code outside a request)      → nothing tenant-scoped is visible (fail closed)
//   a request before authentication          → nothing tenant-scoped is visible
//   bindWorkspace(ws) after authentication    → that workspace only
//   asSystem(fn)                              → every workspace, for the explicit, reviewed cross-tenant paths only (sign-in lookups, the admin, the
//                                               push queue). `grep -n asSystem src` lists every one of them.
//
// What this does NOT protect against: SQL executed by an attacker in the application's database session can set the same settings. RLS here
// stops the application's own mistakes (a missing workspace check, a query without a filter) from crossing tenants; SQL injection is countered by
// parameterised queries and the restricted role's privileges (docs/database-roles.md), not by this.
import { AsyncLocalStorage } from "node:async_hooks";

/** `actor`: who made the request (a session id or `agent:<id>`), for monitoring only; it grants nothing. */
export interface DbContext { workspace?: string; system?: boolean; owner?: boolean; actor?: string; lockWaited?: number }
// One store per process, shared by every bundle: Next.js builds server pages and route handlers into separate module graphs, while the database
// handle is one per process (globalThis.__tendDb). A per-module store would let a page set a context the driver never sees.
const g = globalThis as { __tendDbContext?: AsyncLocalStorage<DbContext> };
const als = (g.__tendDbContext ??= new AsyncLocalStorage<DbContext>());
const WORKSPACE = /^[A-Za-z0-9_.:-]{1,64}$/;

export const dbContext = (): DbContext | undefined => als.getStore();
/** Records who the authenticated caller is, for security monitoring (security-events.ts). It grants nothing. */
export function setActor(actor: string) { const c = als.getStore(); if (c && !c.actor) c.actor = actor; }

/** How long this request has waited for the event lock so far (adds `ms` to it): db.ts shares one lock-wait budget among all the request's transactions. */
export function lockWaited(ms = 0) { const c = als.getStore(); if (!c) return 0; return (c.lockWaited = (c.lockWaited ?? 0) + ms); }

/**
 * Work that follows the gated step of a request, or runs after its response (the gateway's outcome record, after() tasks), starts with a lock-wait
 * budget of its own: it must not inherit what the request already waited. Works on a copy of the context (binds made inside do not reach the request).
 */
export const withFreshLockBudget = <T>(fn: () => T): T => { const c = als.getStore(); return c ? als.run({ ...c, lockWaited: 0 }, fn) : fn(); };

/** A fresh, unauthenticated context for one request (route handlers and server pages). Mutated in place once the caller is authenticated. */
export const withRequestContext = <T>(fn: () => T): T => als.run({}, fn);

/** After authentication: this request may see this workspace. Binding a second, different workspace in the same request is refused. */
export function bindWorkspace(workspace: string) {
  const c = als.getStore();
  if (!c) return;
  if (!WORKSPACE.test(workspace)) throw new Error("invalid workspace id for the database context");
  if (c.workspace && c.workspace !== workspace) throw new Error("this request is already bound to another workspace");
  c.workspace = workspace;
}

/** The platform admin's own routes (approving accounts, verifying the whole audit log) work across workspaces. */
export function bindSystem() {
  const c = als.getStore();
  if (c) c.system = true;
}

/** Runs one reviewed cross-tenant operation. Whatever it binds stays inside it, and so do its event-lock waits: they are not deducted from the request's budget (docs/operations.md). */
export const asSystem = <T>(fn: () => Promise<T>): Promise<T> => als.run({ ...(als.getStore() ?? {}), system: true }, fn);

/**
 * The built-in demo's own maintenance (simulated agents in the default workspace: seeding, retention, reset) runs with the login role's own
 * rights, without the switch to the runtime role. Only possible when the application logs in as the schema owner; with a restricted login it
 * fails (42501) and the demo simply does not prune or reset. Never used for anything a request can direct.
 */
export const asOwner = <T>(fn: () => Promise<T>): Promise<T> => als.run({ ...(als.getStore() ?? {}), system: true, owner: true }, fn);

/** The settings a transaction runs with: values are validated here, so they can be written into SQL as literals. */
export function contextSettings(): { workspace: string; system: "on" | "off"; owner: boolean } {
  const c = als.getStore();
  const workspace = c?.workspace && WORKSPACE.test(c.workspace) ? c.workspace : "";
  return { workspace, system: c?.system ? "on" : "off", owner: !!c?.owner };
}
