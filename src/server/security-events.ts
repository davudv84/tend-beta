// Security monitoring: one structured, redacted log line per security event, alert rules over short windows, and optional delivery of alerts to
// a webhook (TEND_ALERT_WEBHOOK_URL). What it records: kinds, counts, coarse identifiers (hashed). What it never records: passwords, tokens, keys,
// cookies, e-mail addresses in clear, request bodies, IP addresses beyond a /24 (/48 for IPv6).
//
// Log line:  {"tend":"security","kind":"signin.failed","severity":"low","at":…,"fields":{…}}
// Alert:     {"tend":"alert","rule":"auth_failures","severity":"high","count":25,"windowSeconds":300,"summary":"…","at":…}
//
// Counters: with PostgreSQL they are shared by every server instance (the existing `rate_limits` counters, one fixed window per rule and key, see
// setCounterStore), so a distributed attack spread over serverless instances still crosses its threshold, and one alert is raised, not one per instance.
// Without a shared store (the embedded development database) or when the store fails, this process counts on its own, as before. Forward the log lines
// to a log platform and alert there too (docs/monitoring.md). Counting and delivery are best effort and never fail or decide the request that caused
// them; route() keeps them alive after the response (after()), and at most one counter transaction per instance is in flight, so they cannot starve the pool.
import { createHash } from "node:crypto";
import { config } from "./config.ts";
import type { Q } from "./db.ts";
import { withFreshLockBudget } from "./db-context.ts";
import { spend } from "./limits.ts";

export type Severity = "info" | "low" | "medium" | "high" | "critical";
export interface Alert { rule: string; severity: Severity; count: number; windowSeconds: number; summary: string; at: number }

/** Each rule: which kinds it counts, over what window, how many make an alert, and per what (one counter per key). */
interface Rule { rule: string; kinds: string[]; windowSeconds: number; threshold: number; severity: Severity; key?: (f: Fields) => string; summary: (n: number) => string }
export const RULES: Rule[] = [
  { rule: "auth_failures", kinds: ["signin.failed", "signin.blocked"], windowSeconds: 300, threshold: 25, severity: "high", summary: (n) => `${n} failed or blocked sign-ins in 5 minutes` },
  { rule: "auth_failures_account", kinds: ["signin.failed"], windowSeconds: 900, threshold: 10, severity: "medium", key: (f) => String(f.account ?? ""), summary: (n) => `${n} failed sign-ins for one account in 15 minutes` },
  { rule: "mfa_failures", kinds: ["mfa.failed"], windowSeconds: 900, threshold: 3, severity: "high", key: (f) => String(f.account ?? ""), summary: (n) => `${n} wrong second-factor codes after a correct password for one account in 15 minutes (the password may be known)` },
  { rule: "suspicious_api_keys", kinds: ["agentkey.rejected"], windowSeconds: 300, threshold: 50, severity: "medium", summary: (n) => `${n} requests with unknown or revoked agent keys in 5 minutes` },
  { rule: "repeated_denials", kinds: ["authz.denied"], windowSeconds: 300, threshold: 30, severity: "medium", key: (f) => String(f.session ?? ""), summary: (n) => `${n} refused requests from one session or agent in 5 minutes (probing for other tenants' ids or for rights it lacks)` },
  { rule: "tenant_isolation_failure", kinds: ["isolation.failed"], windowSeconds: 3600, threshold: 1, severity: "critical", summary: () => "Database tenant isolation could not be guaranteed at start-up; the server refused to start" },
  { rule: "audit_integrity", kinds: ["audit.failed"], windowSeconds: 3600, threshold: 1, severity: "critical", summary: () => "The audit log hash chain did not verify" },
  { rule: "enforcement_error", kinds: ["enforcement.error"], windowSeconds: 300, threshold: 3, severity: "high", summary: (n) => `${n} server errors on authorization or gateway routes in 5 minutes (agents fail closed: their actions are refused)` },
  { rule: "privilege_change", kinds: ["member.role_changed", "member.invited", "mfa.disabled", "key.revoked", "policy.updated", "policy.central_updated", "policy.central_unassigned"], windowSeconds: 600, threshold: 20, severity: "medium", key: (f) => String(f.workspace ?? ""), summary: (n) => `${n} security-relevant configuration changes in one workspace in 10 minutes` },
];
/** Kinds that are always written as an event line even when no rule counts them (security-relevant configuration). */
const SEVERITY: Record<string, Severity> = {
  "signin.failed": "low", "signin.blocked": "medium", "mfa.failed": "medium", "agentkey.rejected": "low", "authz.denied": "low", "isolation.failed": "critical", "audit.failed": "critical",
  "enforcement.error": "high", "member.role_changed": "medium", "member.invited": "low", "member.removed": "low", "mfa.enabled": "info", "mfa.disabled": "medium",
  "key.revoked": "low", "key.rotated": "info", "policy.updated": "low", "policy.central_updated": "low", "policy.central_assigned": "low", "policy.central_unassigned": "low",
  "account.disabled": "medium", "session.revoked_all": "info", "audit.ok": "info",
};

type Fields = Record<string, string | number | boolean | undefined>;
/** Values that could identify a person or unlock something are hashed (8 hex), addresses cut to their network, anything else bounded. */
const SENSITIVE = /pass|secret|token|key|cookie|authorization|mac|nonce|code/i;
const IDENTIFYING = /^(email|account|user|session)$/i;
const short = (v: string) => createHash("sha256").update(v).digest("hex").slice(0, 8);
/** The counter key's part for one account, session or workspace: 64 bits of a SHA-256 of its internal id (a random id, never an e-mail address or a name), so the counters table holds nothing readable and distinct ids do not meet in one counter. */
const counterKey = (v: string) => createHash("sha256").update(v).digest("hex").slice(0, 16);
export function redact(f: Fields): Fields {
  const out: Fields = {};
  for (const [k, v] of Object.entries(f)) {
    if (v === undefined) continue;
    if (SENSITIVE.test(k)) continue; // never logged, not even hashed
    if (typeof v !== "string") { out[k] = v; continue; }
    if (IDENTIFYING.test(k) || v.includes("@")) { out[k] = `h:${short(v.toLowerCase())}`; continue; }
    if (k === "client") { out[k] = v.includes(":") ? v.split(":").slice(0, 3).join(":") + "::/48" : v.split(".").slice(0, 3).join(".") + ".0/24"; continue; }
    out[k] = v.replace(/tend_sk_[A-Za-z0-9_-]+/g, "tend_sk_…").slice(0, 120);
  }
  return out;
}

interface State { hits: Map<string, number[]>; lastAlert: Map<string, number>; store?: Q | null; pending: Set<Promise<unknown>>; queue: Map<string, { r: Rule; n: number; now: number }>; flying?: boolean; warned?: number; downUntil?: number; sink?: (line: string) => void; deliver?: (a: Alert) => Promise<void> }
const g = globalThis as { __tendSec?: State };
const state: State = (g.__tendSec ??= { hits: new Map(), lastAlert: new Map(), pending: new Set(), queue: new Map() });
/** Tests: capture log lines and deliveries instead of writing them. */
export function _testHooks(h: { sink?: (line: string) => void; deliver?: (a: Alert) => Promise<void>; store?: Q } | null) {
  state.sink = h?.sink; state.deliver = h?.deliver; state.store = h?.store; state.hits.clear(); state.lastAlert.clear(); state.warned = state.downUntil = undefined;
}
/** Tests: this instance's own state (what another serverless instance would not share), so two "instances" can be simulated on one database. */
export function _newInstance() { state.hits.clear(); state.lastAlert.clear(); state.warned = state.downUntil = undefined; }
/** Tests: wait for the counting that securityEvent started in the background. */
export const _settled = async () => { while (state.pending.size) await Promise.allSettled([...state.pending]); };
/** The same, for at most `ms` (route()'s after(): other requests' work on this instance must not keep one request alive for ever). */
export async function settleWithin(ms: number) {
  const end = Date.now() + ms;
  while (state.pending.size && Date.now() < end) await Promise.race([Promise.allSettled([...state.pending]), new Promise((r) => setTimeout(r, Math.max(1, end - Date.now())).unref())]);
}
/** After a store failure, events count locally for this long without trying the store (each try can take its 10 s connect timeout). */
const STORE_PAUSE = 60_000;
/** Most keys waiting for the store; beyond it new keys count locally (bounded memory and bounded work under a flood of distinct keys). */
const MAX_QUEUE = 1000;
/** The database the counters are shared through (set when a PostgreSQL pool opens; null or unset: each process counts on its own). */
export const setCounterStore = (q: Q | null) => { state.store = q; };
const write = (o: unknown) => { const line = JSON.stringify(o); if (state.sink) state.sink(line); else console.warn(line); };
/** One alert per rule (and key) per 15 minutes: a sustained attack is one page, not hundreds. */
const ALERT_EVERY = 15 * 60_000;

/** This process's own count (the embedded database, or the fallback when the shared store fails). */
function countLocal(r: Rule, id: string, now: number): Alert | null {
  const since = now - r.windowSeconds * 1000;
  const list = (state.hits.get(id) ?? []).filter((t) => t > since);
  list.push(now);
  state.hits.set(id, list.slice(-1000));
  if (list.length < r.threshold || now - (state.lastAlert.get(id) ?? 0) < ALERT_EVERY) return null;
  state.lastAlert.set(id, now);
  return { rule: r.rule, severity: r.severity, count: list.length, windowSeconds: r.windowSeconds, summary: r.summary(list.length), at: now };
}

/**
 * The count every instance shares: one fixed window per rule and key in `rate_limits` (not row-level-secured on purpose: it holds hashes and counts, no
 * tenant data; the key carries only the rule and a 16-hex hash of an internal id, see counterKey). Each batch is one atomic upsert, no lock. The alert is
 * raised by whichever instance first sees the threshold, decided by a second one-per-15-minutes counter (one more alert per order of magnitude over the
 * threshold, so a page for 25 events does not hide a run of 2,500), so a sustained attack is a few alerts in total.
 * LIMIT: the window is clock-aligned and fixed. A burst across its edge can hold up to 2 x (threshold - 1) events and never alert (threshold 3: two wrong
 * codes at 14:59:50 and two at 15:00:10 are 4 events in 20 seconds and no alert; the account lockout still applies). Thresholds are unchanged.
 */
async function countShared(store: Q, r: Rule, id: string, n: number, now: number): Promise<Alert | null> {
  const c = await spend(store, `sec:${id}`, r.threshold, { windowMs: r.windowSeconds * 1000, now, cost: n });
  if (c.n < r.threshold) return null;
  const key = `${id}|${Math.floor(Math.log10(c.n / r.threshold))}`;
  if (now - (state.lastAlert.get(key) ?? 0) < ALERT_EVERY) return null; // this instance already alerted, or saw that another did
  const first = (await spend(store, `secalert:${key}`, 1, { now, windowMs: ALERT_EVERY })).n === 1;
  state.lastAlert.set(key, now);
  if (state.lastAlert.size > 1000) for (const [k, t] of state.lastAlert) if (now - t >= ALERT_EVERY) state.lastAlert.delete(k);
  return first ? { rule: r.rule, severity: r.severity, count: c.n, windowSeconds: r.windowSeconds, summary: r.summary(c.n), at: now } : null;
}

/** Events wait here and go to the store one batch at a time: the pool is small, a flood must not take every connection. */
function enqueue(r: Rule, id: string, now: number) {
  const e = state.queue.get(id);
  if (e) { e.n++; e.now = now; } else state.queue.set(id, { r, n: 1, now });
  if (state.flying) return;
  state.flying = true;
  // Its own lock budget: it only writes rate_limits rows (never the event lock), and must not inherit what the request that started it already waited.
  const p: Promise<unknown> = withFreshLockBudget(flush).finally(() => state.pending.delete(p));
  state.pending.add(p);
}
async function flush() {
  try {
    while (state.queue.size) {
      const [id, e] = state.queue.entries().next().value!;
      state.queue.delete(id);
      const paused = e.now < (state.downUntil ?? 0);
      let alert: Alert | null = null;
      try {
        if (!state.store || paused) throw new Error("no counter store");
        alert = await countShared(state.store, e.r, id, e.n, e.now);
      } catch {
        // A failing store must neither fail nor change the request: this process counts instead (and may alert once on its own).
        if (!paused) {
          state.downUntil = e.now + STORE_PAUSE;
          if (e.now - (state.warned ?? 0) > 5 * 60_000) { state.warned = e.now; try { write({ tend: "security", kind: "counter.fallback", severity: "medium", at: e.now, fields: {} }); } catch { /* best effort */ } }
        }
        for (let i = 0; i < Math.min(e.n, 1000); i++) alert = countLocal(e.r, id, e.now) ?? alert;
      }
      try { if (alert) raise(alert); } catch { /* best effort */ }
    }
  } finally {
    state.flying = false; // also after a throw: the next event starts a new flight (no await since the last queue check on the normal path)
  }
}

/** Alert line at once; delivery is tracked in `pending` so that after() in route() keeps it alive. */
const raise = (alert: Alert) => {
  write({ tend: "alert", ...alert });
  const p: Promise<unknown> = (async () => (state.deliver ?? deliverAlert)(alert))().catch(() => {}).finally(() => state.pending.delete(p));
  state.pending.add(p);
};

/**
 * Records a security event. Never throws. The log line is written at once. With a shared store the counting of rules above threshold 1 continues in the
 * background (await `_settled()` in tests; route() does it through after()); without one it counts here and returns the alerts it raised.
 */
export function securityEvent(kind: string, fields: Fields = {}, now = Date.now()): Alert[] {
  const raised: Alert[] = [];
  try {
    write({ tend: "security", kind, severity: SEVERITY[kind] ?? "info", at: now, fields: redact(fields) });
    for (const r of RULES) {
      if (!r.kinds.includes(kind)) continue;
      if (r.key && !r.key(fields)) continue; // a per-account (or per-session) rule needs that key: unknown ones are not lumped together
      const id = `${r.rule}|${r.key ? counterKey(r.key(fields)) : ""}`;
      // Threshold-1 rules (critical) are counted here, at once: they can fire outside any request, and nothing may delay or lose them.
      if (state.store && r.threshold > 1 && now >= (state.downUntil ?? 0) && (state.queue.has(id) || state.queue.size < MAX_QUEUE)) { enqueue(r, id, now); continue; }
      const alert = countLocal(r, id, now);
      if (alert) { raise(alert); raised.push(alert); }
    }
    // Bounded memory under a flood of distinct keys: the oldest-created counters go first (a Map keeps insertion order), never all of them,
    // so a flood cannot wipe the counters of an attack in progress.
    if (state.hits.size > 10_000) for (const k of [...state.hits.keys()].slice(0, 2_000)) { state.hits.delete(k); state.lastAlert.delete(k); }
  } catch { /* monitoring must never break a request */ }
  return raised;
}

/** POSTs an alert to TEND_ALERT_WEBHOOK_URL (HTTPS required in production). The body is the alert only: no customer data. */
export async function deliverAlert(a: Alert, url = config.alertWebhookUrl) {
  if (!url) return;
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "user-agent": "TEND-alerts" }, body: JSON.stringify({ source: "tend", ...a, service: config.appUrl ? new URL(config.appUrl).host : undefined }), signal: AbortSignal.timeout(5_000) });
  if (!r.ok) write({ tend: "security", kind: "alert.delivery_failed", severity: "medium", at: Date.now(), fields: { rule: a.rule, status: r.status } });
}
