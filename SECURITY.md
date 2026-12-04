# Security policy

## Reporting a vulnerability

Report suspected vulnerabilities privately, not in a public issue or pull request:

**https://github.com/davudv84/tend-beta/security/advisories/new** (GitHub private vulnerability reporting; also reachable from the
repository's Security tab, "Report a vulnerability"). Only the maintainers can see the report.

**Private vulnerability reporting is being enabled; until then TODO(founder): interim private contact.** (It is currently disabled on the
repository, so the link above does not accept reports yet.) There is no security e-mail address. TODO(founder): decide whether to publish one.

Please include what you did, what you expected, what happened, and the version or commit. Use only your own accounts and synthetic data. Do not
access other people's data, run denial-of-service tests, or test the hosted service beyond your own workspace. Do not disclose the problem
publicly until a fix is available or we have agreed on a date with you.

What happens next: a maintainer reads the report, tries to reproduce it, and replies in the GitHub advisory thread. A confirmed issue is fixed
and then published as a GitHub security advisory, crediting the reporter if they wish.

- TODO(founder): response-time commitments (acknowledgement, first assessment, time to fix). None are promised until you set them.
- TODO(founder): safe-harbour / legal-protection wording for good-faith researchers. It needs your or a lawyer's decision; none is promised here.
- TODO(founder): whether there is a bounty (there is none today).

## Supported versions

TEND is in beta. Only the latest commit on the default branch and the current hosted deployment receive fixes.

## How vulnerabilities are handled internally

See `docs/incident-response.md` (triage, severity, containment, communication) and `docs/operations.md` (secret rotation, backups,
monitoring). Dependency and code scanning run in `.github/workflows/security.yml` (npm audit, Semgrep, eslint-plugin-security, secretlint and
the security test suites). It runs on pull requests; main (production, e8678bb) predates it and has no CI.

## What is and is not protected

`docs/security-limitations.md` states what TEND enforces and what it does not. `SECURITY-VERIFICATION.md` lists every test behind those
statements and what was **not** verified. These are internal and AI-assisted reviews, not an independent penetration test.
