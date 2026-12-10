# Proposal: Unit and feature tests for every feature

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-10
- **Status:** approved

## Problem

Issue #177. Lau's rule: every feature needs unit tests and a feature (end-to-end) test. Today we have good unit tests, but no test opens Factory Wizard the way a person does, and the `factory` CLI is only tested through its functions. A broken window, button or CLI flag can reach `main` with green CI. We are not ready for a release until this is fixed.

## What we have today

37 tests in `test/*.test.ts` (`node:test` + fast-check), run on Linux and Windows.

| Feature | Unit tests | Feature test |
| --- | --- | --- |
| Rule checks: commits, PR size, files, autonomy map, connectors, projects (`src/checks/`) | yes | no, `src/cli.ts` is never run |
| Connectors to MCP config (`src/integrations.ts`) | yes | no |
| Event log, git history, export (`src/events/`, `wizard/server/log.ts`) | yes | no, `factory export-events` is never run |
| Wizard server: sessions, runner, gate, lead, thread tools, approvals, states, review, agents, sign-in, models, choices | yes, with an in-process fake ACP agent | no |
| Wizard UI state (`wizard/ui/state.ts`) | yes | no |
| Wizard UI views (`wizard/ui/*.ts` Lit components), `main.ts`, `preload.ts`, `mcp.ts` | no | no |

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| Playwright Electron support | https://playwright.dev/docs/api/class-electron | `_electron.launch()` opens the real app, then normal locators and screenshots | Apache-2.0 |
| Electron testing guide | https://electronjs.org/docs/latest/tutorial/automated-testing | Recommends Playwright; WebdriverIO is the other option | MIT |
| ACP TypeScript SDK | https://github.com/agentclientprotocol/typescript-sdk | `acp.agent()` to write a scripted fake agent over stdio, as our unit tests already do in-process | Apache-2.0 |
| xvfb-run | https://manpages.debian.org/xvfb-run | Virtual screen for Electron on the Linux CI runner | MIT |

## Options

1. **Playwright (`playwright-core`) driven from `node:test`.** One test runner, no browser downloads, works with Lit in the light DOM. Cost: one dev dependency. Risk: `_electron` is marked experimental, but it is what Electron itself recommends.
2. **`@playwright/test` runner.** Gives traces and an HTML report, but a second runner and config next to `node:test`.
3. **WebdriverIO with the Electron service.** Mature, but heavier setup and a second style of test.

## Recommendation

Option 1.

- **Fake agent.** `test/feature/fake-agent.mjs` speaks ACP over stdio and follows a short script (reply, ask permission, edit a file, end turn). Each test makes a temp git repo with a `wizard.yaml` whose `agent: fake` profile runs it. CI needs no credentials and no network.
- **Helper.** `test/feature/wizard.ts` makes the temp repo, launches the app (optionally a packaged `.exe` for the installer work) and closes it.
- **Feature tests**, one file per area, in `test/feature/*.test.ts`, run with `npm run test:feature`. The agents thread started this folder with a raw CDP helper (#203); we keep its names and move it to Playwright (#204).
- **CLI feature tests** run `factory check all` and `factory export-events` as a child process on a temp repo, in `test/cli.test.ts`.
- **CI.** Linux job under `xvfb-run`, and the Windows job, both run `npm run test:feature` after `npm test`.
- **Rule.** `rules/tests.md` and `AGENTS.md` say every feature needs unit tests and a feature test; the PR template gets a checkbox. CI lists changed source files with no test change in the PR summary, as it already does for new test files. It warns; it does not fail.

## Plan (one issue and one PR each, at most 8 files)

1. This proposal and the testing rule (`rules/tests.md`, `AGENTS.md`, PR template)
2. Harness: `playwright-core`, fake agent, helper, first test (app opens, shows projects), CI jobs (#204)
3. Feature test: lead chat, start a thread, approval card, thread states
4. Feature test: review a thread (diff, proposals, decision) and the Rules and Connectors tabs
5. Feature test: agent profiles and sign-in status (#203, merged), LOCAL badge
6. CLI feature tests: `check all`, `check autonomy`, `export-events` (#207, merged)
7. CI: list source changes without test changes in the PR summary
8. Fill unit gaps found on the way (e.g. `mcp.ts`, UI helpers)

Areas other threads are building now (connector store, Agents view, installer) get their feature tests in those threads, using this harness.

## Zones and autonomy

Touches `test/`, `rules/`, `.github/`, `package.json`. No change to production code, except small `aria-label`s if a view has no stable way to find a button.

## Open questions

- [x] Should the "no test change" CI note warn or fail the PR? Lau, 2026-12-10: warn only.
- [ ] Is a coverage number wanted (Node's built-in `--experimental-test-coverage`), or is "a unit and a feature test per feature" enough? Recommended: no number for now.
