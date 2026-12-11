# Proposal: Readiness, screenshots, lessons and a night shift (phase G)

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-11
- **Status:** approved

## Problem

Four articles on AI software factories (Firecrawl, Port, Factory, Abtion) name four things the template does not do yet:

1. Nothing checks whether an adopter's repo is ready for agents before they start. In an old repo, the first threads fail on a missing tool or a red test suite, and the agent gets the blame.
2. Threads need a person at the Wizard for every start and every permission question. Abtion's "people by day, agents by night" rhythm is not possible.
3. `rules/review.md` asks for screenshots, but nothing takes them. A UI change can pass every check and still look broken.
4. The same mistake can fail many threads, but nothing spots the repeat and turns it into a rule, skill or test.

Tracking issue #509, sub-issues #510 to #519. Comparison: https://claude.ai/artifact/PWHnYABhiqDqr6Vqmy8hmD. Like phases A to D, all of it runs inside Factory Wizard, not in paid cloud CI.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| Factory "Agent Readiness" | https://factory.com/articles/what-is-a-software-factory | The idea: list what in a repo blocks agents before giving them work | n/a (idea only) |
| Electron `webContents.capturePage` and `console-message` | https://www.electronjs.org/docs/latest/api/web-contents | Screenshots and console errors from a hidden window, with no browser download | MIT |
| Electron `powerSaveBlocker` | https://www.electronjs.org/docs/latest/api/power-save-blocker | Keep the PC awake during the night shift | MIT |
| Spotify Fleetshift, Stripe agent caps | https://www.firecrawl.dev/blog/ai-software-factory | Unattended runs stop at a PR; a cap on tries before a person looks | n/a (pattern) |
| Abtion "people by day, agents by night" | https://www.abtion.com/articles/people-by-day-agents-by-night | Morning review of overnight work, shared lessons | n/a (pattern) |
| Our own modules | `wizard/server/checks.ts`, `verify.ts`, `duplicates.ts`, `capacity.ts`, `src/metrics/` | Check runner, Verify station, duplicate check, thread queue, event log metrics | Apache-2.0 |

## Options

1. **Build all four in the Wizard and the factory CLI (recommended):** small modules next to the existing ones, same event log. No new service.
2. **Run the night shift and screenshots in GitHub Actions:** easy to schedule, but it is paid cloud CI, code leaves the company, and it breaks Lau's local-first rule.
3. **Do nothing:** adopters keep failing on unready repos, UI changes ship without proof, and agents only work while someone watches.

## Recommendation

Option 1, in small PRs, each with unit tests and a feature test.

1. **`factory readiness` (#511).** Checks what an agent needs: `factory/wizard.yaml` and its checks, a tests check, every check's program on `PATH`, the agent's program, `gh` signed in, at least one zone where agents may work, and no tracked `.env` files. `--run` also runs each check once on the current commit: a check that already fails before any agent change is a blocker. Each line is ok, warning or blocking, with a fix. Exit 1 on a blocker. `--json` for tools.
2. **Readiness in the Wizard (#512).** A **Check readiness** button in the Project tab with the same list.
3. **Screenshots (#513, #514).** A `screenshots:` block in `factory/wizard.yaml`: the start command, the pages to open, widths (default 1280 and 375) and which files count as UI. When a thread changes UI files, the Verify station starts the app at the base commit and at the thread's commit, opens each page in a hidden Electron window, and saves PNGs and console errors in `.factory/wizard/evidence/<thread>/`. The thread's review panel shows them side by side. Logged as `verify.screenshots`.
4. **Lessons (#515, #516).** Read failed `checks` and Verify findings from the event log. When the same check or finding fails in 3 or more threads within 14 days, log `lesson.suggested` and show it in the Numbers tab with the threads and a suggestion (rule, skill or test). `factory lessons [--days 7]` prints them as Markdown for a team show-and-tell.
5. **Night shift (#517, #518).** A `night_shift:` block in `factory/wizard.yaml`, off by default. Defaults are on the safe side:
   - only issues Classify labelled ready, and only when every zone they touch is at autonomy level 2 or higher;
   - at most `max_issues` (default 3) per night, within `max_threads`;
   - the duplicate check runs first;
   - each thread stops at a draft PR, never merges;
   - a permission question is denied, logged as `permission.parked` and shown in the morning;
   - at the end time the Wizard stops running threads; the PC is kept awake in between.
   A **Morning report** in the Wizard lists each night thread: what it built, checks, Verify verdict, cost and parked questions.
6. **Docs (#519).** `docs/wizard.md`, a readiness section in `docs/getting-started-windows.md`, `factory/stations.md` and the feature map.

Order: readiness first (smallest, and it helps every adopter), then screenshots, then lessons, then the night shift, which builds on all of them.

## Zones and autonomy

Touches `src/`, `test/` (tooling, level 2), `wizard/` (level 2), `factory/wizard.yaml` and the event schema (governance, level 1, human review) and `docs/`. No new access for agents. The night shift gives agents less freedom than a person at the desk: it denies every permission question instead of asking.

## Decisions (Lau, 2026-12-11)

- [x] The night shift runs on a person's PC with the Wizard open. A shared company runner stays an open question.
- [x] Night shift limits as above: ready issues only, zones at level 2 or higher, draft PR, never merge, questions parked.
- [x] Phase G may be built now, alongside phases E and F.
