# Proposal: Verify loop inside Factory Wizard (phase A)

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-10
- **Status:** approved

## Problem

Today a Wizard thread runs only `factory check all` after each turn. Lint, types and tests run in GitHub CI, after the PR is open. A pass is not tied to a commit, so an old pass can look like it covers new code. Verification is a cloud workflow (`factory-verify.md`), no one records who accepted what, and when checks fail the thread just stops.

Tracking issue #222, sub-issues #223 to #227. Lau decided that checks, verification and feedback run inside what adopters install (Factory Wizard), with GitHub CI as a backstop.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| Aider lint and test loop | https://aider.chat/docs/usage/lint-test.html | Run the repo's own lint and test commands after each edit, feed failures back, stop after a few tries (Aider stops after 3) | Apache-2.0 |
| Vitest `related`, Jest `--findRelatedTests` | https://vitest.dev/guide/cli | Pick tests by walking imports from the changed files; run everything when config changes | MIT |
| in-toto attestations | https://github.com/in-toto/attestation | Evidence names its subject by digest; here the subject is the commit SHA | Apache-2.0 |
| eve software factory | https://github.com/vercel-labs/eve-software-factory-template | The verifier never sees the author's reasoning | MIT |
| `skills/verify` (pstack) | `skills/verify/SKILL.md` | The verifier's steps and the three verdicts | MIT |

## Options

1. **Build the loop in the Wizard (recommended):** a small check runner module, commands set in `factory/wizard.yaml`, events in the existing log. Low cost, reuses threads, worktrees and the gate.
2. **Run a local CI engine** such as `act` for GitHub Actions: reuses the CI files, but needs Docker on every laptop and is slow for the inner loop.
3. **Do nothing:** checks stay in paid cloud CI and evidence stays loose.

## Recommendation

Option 1, in six small PRs.

1. **Check runner (#223).** `checks:` in `factory/wizard.yaml` lists named commands (lint, types, tests, factory). The Wizard runs them in the thread's worktree and logs a `checks` event with the commit SHA and whether the tree was clean. A result counts only for that commit: when HEAD moves or files change, the Wizard shows the checks as out of date and runs them again before a PR. The PR body says which commit passed. The runner is a plain module with no Electron code, so a shared company runner can call it later. Commands come from the main checkout, never from the agent's worktree, so an agent cannot weaken its own checks.
2. **Test selection (#227).** A check can have a `related:` command with `{files}`. After each agent turn the Wizard runs only tests that import a changed file (directly or through other files). It runs the full suite before a PR, and also when `package.json`, the lock file or a config file changed.
3. **Repair loop (#226).** `repair_tries: 3` in `factory/wizard.yaml`. When checks fail, the Wizard sends the failing output back to the agent and checks again, up to the limit. A check can say `on_fail: person`; checks that could not run, autonomy failures and the same failure twice in a row also go to a person. The thread then stops as blocked with a named gap. Each try and each stop is logged.
4. **Verify station (#224).** A Verify button in Diff and checks, enabled when checks pass at HEAD. It starts a verifier thread in a fresh worktree at that commit, with `verify_agent` from `factory/wizard.yaml`, and a prompt built from `skills/verify` and the proposal. It never gets the author's transcript. Its verdict is logged with the commit on the author's thread. A verdict for an older commit shows as out of date.
5. **Acceptance record (#225).** When a person approves a proposal or opens the draft PR, the Wizard logs `acceptance`: who, what, which commit, and the checks and verdict it was based on. New event types go into `factory/events.schema.json` and the research export.
6. **Docs.** `docs/wizard.md` explains the loop; `factory-verify.md` stays as the CI backstop until the local station has run on real work.

## Zones and autonomy

Touches `wizard/`, `factory/` config and schema, `test/` and `docs/`. No new access for agents. Running check commands is done by the Wizard, not by the agent, and uses commands a person committed to the main checkout.

## Open questions

- [ ] Shared company runner: same module behind a small server, or a CLI the company's own scheduler calls? (Left for later, the runner is built to allow both.)
- [ ] Should the default `verify_agent` be a different vendor than the author's, for real independence? This proposal keeps the default agent but a fresh session.
