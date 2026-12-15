# Proposal: simulate the Windows run and the first agent task

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-15
- **Status:** approved

## Problem

Two adopter-doc steps need a person with a signed-in agent on a Windows machine: clicking through the guide (#109) and a first real agent task on eShopOnWeb (#108). Nobody has a case setup yet, so both are stuck. Issue #904, part of #105.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| Our feature tests | `test/feature/wizard.ts`, `fake-agent.mjs` | Open the real Wizard with Playwright and a fake ACP agent | Apache-2.0 |
| Guide smoke test | `.github/workflows/guide.yml` | Clean Windows runner, Copier copy, install, build | Apache-2.0 |
| Ollama | https://ollama.com | Run a small open model on the runner for a real agent | MIT |
| eShopOnWeb | https://github.com/dotnet-architecture/eShopOnWeb | The worked example codebase, pinned at `4da8212` | MIT |

## Options

1. **Scripted agent:** a small ACP agent that plays a fixed script for one task ("add a unit test for the basket total"): it reads files, writes a proposal, asks to edit a test, writes and commits it. A Playwright script clicks through the real Wizard on eShopOnWeb on `windows-latest` and saves a screenshot per step. Fast (about 10 minutes), the same every run, no secrets.
2. **Small local model:** the same run, but Claude Code talks to a small Ollama model on the runner. Shows what a real agent does, but slow (30+ minutes on CPU), weak, and different every run.
3. **Both:** option 1 as the weekly test, option 2 run by hand now and then, with its screenshots and log kept for the example page.
4. **Do nothing:** both steps wait for a person with a setup.

## Recommendation

Option 3, building option 1 first. The scripted run tests every click on Windows and gives the worked example real screenshots. The local-model run shows, once, what an agent actually does on legacy code, which also matters for the research.

Neither replaces one real run by a person: a scripted agent cannot test sign-in, and a small model is far weaker than the agents companies will use. #108 and #109 stay open for that, with the simulated results linked.

## Zones and autonomy

Touches `test/` (tooling, auto), `.github/workflows/` (governance, manual, human review) and `docs/` (auto). The scripted agent is a test fixture; it is never listed in `factory/wizard.yaml`. No new access.

## Open questions

- [x] Option 3, scripted first. Lau asked for the work to go on overnight without waiting for approvals (2026-12-15), so the recommended option was taken.
- [x] Small model: `qwen3:4b`, which fits a runner's 16 GB. Recommended option taken.
