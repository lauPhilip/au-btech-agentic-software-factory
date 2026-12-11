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

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| ESLint cache | https://eslint.org/docs/latest/use/command-line-interface#caching | `--cache` | MIT |
| TypeScript incremental builds | https://www.typescriptlang.org/tsconfig/#incremental | `--incremental` | Apache-2.0 |
| Vite dynamic import | https://vite.dev/guide/features#dynamic-import | lazy chunk for xterm, as Monaco does | MIT |
| esbuild bundling | https://esbuild.github.io/api/#bundle | prebuilt CLI and main bundle | MIT |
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
