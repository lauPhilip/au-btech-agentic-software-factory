# Proposal: make Wizard and factory features at least 2x faster

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-11
- **Status:** approved

## Problem

Lau asked to make every feature "110% faster", and to show with numbers where that can't be done. We read that as at least 2x: the time cut by more than half. Parent issue #469. Full table per feature: https://claude.ai/artifact/RQotTLA6zU1VGH2UqAdPUZ.

We split time in two. **Our time** is what the Wizard, the CLI and the tests do; we can cut it. **Outside time** is the model, the network, GitHub, npm and Electron itself; we can't cut it, but we show it.

## Measured on main (#434)

4-core Linux, fake agent unless it says real agent. `npm run bench` repeats these.

| What | Now | Target | Gets 2x? |
| --- | --- | --- | --- |
| Start a real agent (lead, thread, verify, Agents tab) | 0.96 s warm through `npx`, 11.2 s first time; 0.36 s with `node` | 0.36 s | Yes |
| Checks after each turn | about 8 s, one after the other | about 2.5 s | Yes |
| Full checks before a PR | about 29 s (tests 21 s, types 4.2 s, lint 2.1 s, factory 0.65 s) | about 8 s | Yes |
| `npm test` | 22.5 s, of which `test/cli.test.ts` 16.7 s | about 8 s | Yes |
| `npm run test:feature` | 5 min 48 s, one test waits 2 real minutes | 1.5 to 2 min | Yes |
| CI | about 7.5 min, bound by Windows feature tests | about 3.5 min | Yes |
| Window usable after start | 0.95 s; an empty Electron window takes 0.28 s | about 0.6 s | Our part only |
| `factory` CLI per call | 0.38 to 0.44 s, 0.2 s of it is tsx | about 0.2 s | Close |
| Installer | 118 MB, Electron about 85% | about 105 MB | No |
| Model turns, `gh` calls, `npm ci`, deploy commands | varies | none | No, outside |
| Clicks inside the app, gate, event log, store | under 100 ms | none | Already instant |

## CI: push to green

Lau asked (2026-12-11) for CI 200% faster, so 3x: push to green from about 24 min to about 8 min. Measured on 40 green pull request runs on 2026-12-11:

| Job | Waits in queue (median) | Runs (median) |
| --- | --- | --- |
| checks (Linux) | 12.6 min | 48 s |
| features (Linux) | 14.8 min | 6.7 min |
| windows | 7.1 min | 9.6 min |
| installer (Windows) | 10.1 min | 2.8 min |
| Whole run, push to all green | 23.7 min (p90 35 min, best 13.7 min) | |

Most of the time is **waiting for a runner**, not running. Many threads push at once. Each push asks for 4 CI jobs (2 on Windows) and 2 CodeQL jobs, about 20 runner minutes. We saw up to 20 Windows jobs at the same time, which is the cap for a free public repo. When the cap is full, every new job waits.

So the fix is fewer runner minutes per push, most of all on Windows:

1. Feature tests 3 at a time (#557): features job 6.7 min to 2.2 min, measured on #557.
2. The installer gets its own workflow. It runs on every push to `main` and on pull requests that touch packaging. That frees one Windows job on about 3 of 4 pull requests.
3. Windows skips the type check. Types do not depend on the OS, and Linux checks them already.
4. CodeQL skips pull requests that only change Markdown, `docs/` or `specs/`.

Already in place: old runs on the same branch are cancelled. Only `checks` and `windows` are required, and the branch need not be up to date, so a merge queue would add a step and save nothing.

**Can it reach 3x?** Running time, yes: the slowest required job goes from about 10 min to about 4 min. Queue time depends on how many threads push at the same time, which we do not control. With about 45% fewer Windows minutes per push, the queue should shrink by more than that, because a full cap makes every job wait. We measure the same 40 runs again after the changes. Not taken: more shards (more jobs, longer queue), paid larger runners (Lau wants no paid cloud CI), and skipping Windows feature tests on pull requests (the Wizard ships on Windows).

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| ESLint cache | https://eslint.org/docs/latest/use/command-line-interface#caching | `--cache` | MIT |
| TypeScript incremental builds | https://www.typescriptlang.org/tsconfig/#incremental | `--incremental` | Apache-2.0 |
| Vite dynamic import | https://vite.dev/guide/features#dynamic-import | lazy chunk for xterm, as Monaco does | MIT |
| esbuild bundling | https://esbuild.github.io/api/#bundle | prebuilt CLI and main bundle | MIT |
| GitHub Actions path filters | https://docs.github.com/en/actions/writing-workflows/workflow-syntax-for-github-actions#onpushpull_requestpull_request_targetpathspaths-ignore | `paths`, `paths-ignore` | n/a |
| node:test concurrency | https://nodejs.org/api/test.html#running-tests-from-the-command-line | `--test-concurrency` | MIT |

## Options

1. **Fix our own time, one PR each (recommended):** 8 small PRs, each with before and after numbers.
2. **Switch runtime (Tauri, Electrobun):** smaller installer and start, but Lau chose Electron + Lit; large rewrite.
3. **Do nothing:** CI stays at 7.5 min and each agent start pays `npx`.

## Recommendation

Option 1, in this order: #470 this proposal and `npm run bench`, #471 agents without `npx`, #472 checks at the same time with caches, #473 lazy terminal, #474 prebuilt CLI, #475 faster unit tests, #476 faster feature tests, #477 smaller installer.

## Zones and autonomy

Touches `wizard/`, `src/`, `test/` and CI config. No new access.

## Open questions

- [x] Lau approved all 8 PRs on 2026-12-11.
