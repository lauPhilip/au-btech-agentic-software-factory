# Proposal: Secret scan and new-package check

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-15
- **Status:** approved (Lau asked for this work overnight with the recommended answers); open for review in each PR

## Problem

The proof work (#866) found two gaps. Nothing looks for keys or tokens in an agent's commits, and nothing checks a package an agent adds: that it exists, is not days old or a typo of a known name, has an OK licence and no known holes. Tracking issue #962. Write-up: https://claude.ai/artifact/WcYv9GgZ3ZByfJu8WbfjRQ

## Kill criteria

If either check gives more than one false alarm a week on our own repo by 2027-03-01, we narrow its rules or drop it.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| secretlint | https://github.com/secretlint/secretlint | Secret rules (cloud keys, GitHub, npm, Slack, private keys), masked JSON report, runs with Node only | MIT |
| gitleaks | https://github.com/gitleaks/gitleaks | Second secret engine in CI, over every commit of a PR | MIT |
| OSV API | https://google.github.io/osv.dev/api/ | Known holes for a package version, one batch call, any ecosystem | free, Apache-2.0 data |
| osv-scanner | https://github.com/google/osv-scanner | Not now: a Go binary that scans the whole repo, not what is new | Apache-2.0 |
| npm registry | https://github.com/npm/registry/blob/main/docs/REGISTRY-API.md | Publish time, existence, weekly downloads | free |

## Domain examples

None.

## Options

1. **Node-only checks in the factory CLI (recommended):** `factory secrets` runs secretlint through a pinned npx on the lines each commit adds. `factory packages` diffs lockfiles and asks OSV and the npm registry. Works on any PC with Node, in the Wizard and in CI. Cost: two small modules.
2. **Go binaries (gitleaks, osv-scanner) in the Wizard:** the best known tools, but every PC needs them installed or downloaded and checked. Cost: a download and hash step per platform.
3. **Do nothing:** an agent can push a key or pull in a fresh, malicious package, and only GitHub's own scans might see it after the push.

## Recommendation

Option 1, with gitleaks in CI as a second engine. The secret scan reads every commit in the range, not only the last version of each file, because a key removed in a later commit is still pushed. The package check fails when it cannot reach OSV or the registry, so a gap is never shown as green. It runs before a PR only.

## Zones and autonomy

`src/` and `factory/` (governance zone for factory/security.yaml). No more access than today; the package check reads public APIs only.

## Open questions

Answered with the recommended choice, open for review:

- [x] Fail when offline? Yes, for the package check.
- [x] Minimum age for a new version: 7 days.
- [x] Ecosystems: npm first; NuGet and Python next through the same OSV call.
- [x] A secret in history: the check says to rotate the key and rebuild the branch. The Wizard does not rewrite history.
