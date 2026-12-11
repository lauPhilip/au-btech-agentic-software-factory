# Security policy

## Reporting a vulnerability

Report a security hole in private through [GitHub private vulnerability reporting](https://github.com/lauPhilip/au-btech-agentic-software-factory/security/advisories/new). Do not open a public issue. We aim to reply within 7 days.

## Agents on a public repository

This repo runs coding agents in CI. Anyone can write issues, pull requests and comments that reach those agents. So we follow the "Rule of Two". No agent job has all three of: untrusted input, secrets, and the power to change things.

In practice:

- Agent workflows trigger only for maintainers and collaborators.
- Job tokens can only read by default. A job gets write access only where it needs it.
- Agents open draft pull requests only and never merge.
- Third-party actions are pinned to a full commit SHA.
- CodeQL scans every pull request. OpenSSF Scorecard checks the repo each week. Both report to code scanning.
- Branch rulesets block direct pushes to `main`.
- Secret scanning and push protection are enabled.
- Connectors use test logins only. Real (production) logins never enter the factory.

Prompt injection is in scope. For example: text in an issue that makes an agent leak data or go beyond its task.

## Supported versions

Only the latest release receives security fixes.
