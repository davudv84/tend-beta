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
// to a log platform and alert there too (docs/monitoring.md). Counting and delivery run after the request's own work, are best effort, and never delay,
// fail or decide the request that caused them.
import { createHash } from "node:crypto";
import { config } from "./config.ts";
import type { Q } from "./db.ts";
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

interface State { hits: Map<string, number[]>; lastAlert: Map<string, number>; store?: Q | null; pending: Set<Promise<unknown>>; sink?: (line: string) => void; deliver?: (a: Alert) => Promise<void> }
const g = globalThis as { __tendSec?: State };
const state: State = (g.__tendSec ??= { hits: new Map(), lastAlert: new Map(), pending: new Set() });
/** Tests: capture log lines and deliveries instead of writing them. */
export function _testHooks(h: { sink?: (line: string) => void; deliver?: (a: Alert) => Promise<void>; store?: Q } | null) {
  state.sink = h?.sink; state.deliver = h?.deliver; state.store = h?.store; state.hits.clear(); state.lastAlert.clear();
}
/** Tests: this instance's own state (what another serverless instance would not share), so two "instances" can be simulated on one database. */
export function _newInstance() { state.hits.clear(); state.lastAlert.clear(); }
/** Tests: wait for the counting that securityEvent started in the background. */
export const _settled = async () => { while (state.pending.size) await Promise.allSettled([...state.pending]); };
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
 * tenant data; the key carries only the rule and a 16-hex hash of an internal id, see counterKey). Each event is one atomic upsert, no lock. The alert is raised by whichever instance
 * first sees the threshold, decided by a second one-per-15-minutes counter, so a sustained attack is one alert in total. A fixed window can split a
 * burst across its edge (the same number of events in a window is needed; none is double counted), so the shared count may lag a sliding one by up to
 * one window; the thresholds are unchanged.
 */
async function countShared(store: Q, r: Rule, id: string, now: number): Promise<Alert | null> {
  const c = await spend(store, `sec:${id}`, r.threshold, { windowMs: r.windowSeconds * 1000, now });
  if (c.n < r.threshold) return null;
  if ((await spend(store, `secalert:${id}`, 1, { windowMs: ALERT_EVERY, now })).n !== 1) return null;
  return { rule: r.rule, severity: r.severity, count: c.n, windowSeconds: r.windowSeconds, summary: r.summary(c.n), at: now };
}

const raise = (alert: Alert) => { write({ tend: "alert", ...alert }); void (state.deliver ?? deliverAlert)(alert).catch(() => {}); };

/**
 * Records a security event. Never throws. The log line is written at once. With a shared store the counting continues in the background (await
 * `_settled()` in tests) and the return value is empty; without one it counts here and returns the alerts it raised.
 */
export function securityEvent(kind: string, fields: Fields = {}, now = Date.now()): Alert[] {
  const raised: Alert[] = [];
  try {
    write({ tend: "security", kind, severity: SEVERITY[kind] ?? "info", at: now, fields: redact(fields) });
    for (const r of RULES) {
      if (!r.kinds.includes(kind)) continue;
      if (r.key && !r.key(fields)) continue; // a per-account (or per-session) rule needs that key: unknown ones are not lumped together
      const id = `${r.rule}|${r.key ? counterKey(r.key(fields)) : ""}`;
      const store = state.store;
      if (store) {
        // A failing store must neither fail nor change the request: this process counts instead (and may alert once on its own).
        const p: Promise<unknown> = countShared(store, r, id, now).catch(() => countLocal(r, id, now)).then((a) => { if (a) raise(a); }).catch(() => {}).finally(() => state.pending.delete(p));
        state.pending.add(p);
        continue;
      }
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
