# Security policy

## Reporting a vulnerability

Report vulnerabilities privately through [GitHub private vulnerability reporting](https://github.com/lauPhilip/au-btech-agentic-software-factory/security/advisories/new). Do not open a public issue. We aim to acknowledge a report within 7 days.

## Agents on a public repository

This repository runs coding agents in CI, and anyone can write issues, pull requests and comments that reach those agents. We follow the "Rule of Two": no agent workflow combines all three of untrusted input, access to secrets, and the power to change state.

In practice:

- Agent workflows trigger only for maintainers and collaborators.
- Workflow tokens are read-only by default. Write access is granted per job, as narrowly as possible.
- Agents open draft pull requests only and never merge.
- Third-party actions are pinned to a full commit SHA.
- CodeQL scans every pull request, and OpenSSF Scorecard checks the repository weekly. Both report to code scanning alerts.
- Branch rulesets block direct pushes to `main`.
- Secret scanning and push protection are enabled.
- Connectors to external systems use sandbox credentials only. Production credentials never enter the factory.

Prompt injection reports, such as text in an issue that makes an agent leak data or act outside its task, are in scope.

## Supported versions

Only the latest release receives security fixes.
