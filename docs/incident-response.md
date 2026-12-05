# Incident response

For anyone running TEND. Keep it short in an incident; details are in `docs/operations.md`.

## Severity

| Level | Examples | Response (internal targets, not a customer commitment) |
| --- | --- | --- |
| SEV-1 | Cross-tenant data exposure; an agent action ran without the approval TEND should have required; admin token, context key or database credentials leaked; audit log altered | Start now, all hands, notify affected customers once the facts are clear |
| SEV-2 | One account or agent key compromised; a bypass that needs unusual conditions; start-up running without isolation in production | Same day |
| SEV-3 | Hardening gaps, noisy failures, a vulnerability with no known exploitation path | Next release |

## Hardened build (not yet in production): detection signals

These exist on `security/ci-green` (PR #3, not merged). Production (main @ e8678bb) has none of the alerts below; there the only signals
are the server log and the audit chain, and `docs/operations.md` ("Monitoring") applies: no built-in alerting.

Evidence: `docs/monitoring.md` (rules, thresholds, tests MON-1 to MON-4, `scripts/alerts-e2e.mjs`) and `docs/audit.md`.

- Alerts to `TEND_ALERT_WEBHOOK_URL`, one per rule and key per 15 minutes (counters shared across instances on PostgreSQL, per process on the embedded database; `docs/monitoring.md`): `auth_failures`, `auth_failures_account`,
  `mfa_failures`, `suspicious_api_keys`, `repeated_denials`, `tenant_isolation_failure` (critical), `audit_integrity` (critical),
  `enforcement_error`, `privilege_change`.
- Security events as one JSON line each in the server log (`src/server/security-events.ts`), redacted.
- Audit chain verification: `npm run tend -- audit-verify`, with `--checkpoint` against a checkpoint you kept; `/api/admin/audit`.
- Alert events in the workspace's own activity: `authorization_replay` and `authorization_mismatch` (`src/server/authz.ts`).
- Start-up refusals (`tenant isolation cannot be guaranteed`, `database schema is out of date`) in the start-up log.
- Not available: anomaly detection, persistent alerts, a SIEM integration, paging. Something that skips TEND (a cooperative integration that
  ignores its answer) leaves no signal; a missing report is the only hint.

## Steps

1. **Record.** Open one incident note: time, who, what was seen. Write every action with its time. Do not paste secrets into it.
2. **Preserve.** Before changing anything: take an audit checkpoint (`npm run tend -- audit-verify`), `auth_events`: read the latest in Settings → Security, or from a database snapshot; there is no export endpoint,
   keep the provider's logs, and take a database snapshot or dump (`docs/operations.md`).
3. **Contain** (pick what applies; revoking keys and pausing agents are the first moves):
   - Agent misbehaving: pause it (dashboard, `POST /api/v1/agents/<id>/control`) and revoke its key (`DELETE /api/v1/agents/<id>/keys`).
   - Account compromised: an admin disables it (`/api/admin/users/<id>`), which ends its sessions; revoke the agent keys it created.
   - Admin token leaked: rotate `TEND_ADMIN_TOKEN` (ends every admin session).
   - Context key or database credentials leaked: rotate them (`docs/operations.md`), then the runtime role's password.
   - Tenant isolation in doubt: keep `TEND_DB_ISOLATION` on; if the application layer is suspected, take the service offline rather than turn
     isolation off.
4. **Investigate.** `audit-verify --checkpoint <the last kept one>`; `npm run tend -- audit` for the agents involved; `auth_events` for sign-ins
   and rejected keys around the time. Work out which tenants, agents and actions are affected.
5. **Fix** with a regression test that fails before the fix. A second person reviews it (internal target, not a customer commitment).
6. **Recover.** Restore from backup only into a new database and verify it (`docs/operations.md`, "After a restore").
7. **Notify.** Tell affected customers what happened, what data or actions were involved, what was done, and what they should do (for
   example rotate their agent keys). Meet any legal notification deadlines that apply to you (e.g. GDPR: 72 hours to the authority for a personal
   data breach).
8. **Review** within two weeks (internal target, not a customer commitment): timeline, cause, why tests did not catch it, follow-up actions with owners.

## Open decisions for the founder

Nothing below is promised to customers until it is filled in.

- TODO(founder): the incident contact and who is on call (name, address, phone). Private vulnerability reporting is being enabled; until then TODO(founder): interim private contact (`SECURITY.md`).
- TODO(founder): the notification deadline to customers and the regulator you commit to, and who decides that a personal-data breach occurred.
  The 72-hour GDPR figure above is a legal rule that may apply, not a commitment made here.
- TODO(founder): legal duties: controller or processor role, data protection authority, contract terms. The imprint, privacy and terms
  pages are incomplete (`src/components/marketing/site.ts` has blank provider, address, phone and contact e-mail).
- TODO(founder): whether and how an incident is published (status page, GitHub advisory).

## Not in place yet

- An on-call rotation and paging. Alerts exist only in the hardened build and only as a webhook (see above); on production there is no built-in alerting (`docs/operations.md`, "Monitoring").
- A rehearsed incident (tabletop exercise). **Not done.**
