# Factory Wizard feature map

Every feature in Factory Wizard: what it does, where its code is, and which tests cover it. Use it to find your way around the app, to review a change, or to spot what is not tested yet.

It describes `main` on 11 December 2026. Screenshots come from the real app with the fake agent from the feature tests (`test/feature/fake-agent.mjs`). No model was called.

![The Workbench with the lead chat and one thread](img/overview.png)

## The window

The window has a header bar, one page at a time and a taskbar. It opens on the Desktop, which has an icon per page. Each area has its own doc:

| Area | What you do there | Doc |
| --- | --- | --- |
| Header and setup bar | Pick the project, reload, see missing tools | [Window and safety](window.md) |
| Desktop, taskbar and pages | Open pages, see what waits in Today, set up the project and its agent, read the rules, add connectors | [Desktop and pages](projects.md) |
| Workbench: lead chat | Talk to the lead agent, approve new threads, read thread reports | [Lead chat](lead.md) |
| Workbench: threads | Follow threads, answer permission requests, review the diff and checks, open a draft PR | [Threads](threads.md) |

Under the window sit the parts you do not see: the zone gate, the event log, the agent runner, the tool bridge for the lead, and the host proxy for connectors. They are on the same pages, next to the UI parts that use them.

## Features and tests

Unit tests are in `test/*.test.ts` (`npm test`). Feature tests open the real Wizard with the fake agent: `test/feature/*.feature.test.ts` (`npm run test:feature`), plus a few end-to-end tests inside `test/connectors.test.ts` and `test/cli*.test.ts`. A dash means no test.

| # | Feature | Code | Unit test | Feature test |
| --- | --- | --- | --- | --- |
| W1 | Header bar: project picker, error text, Reload and About | `ui/app.ts`, `ui/header.ts` | ui.test.ts: the header adds a sign-in step… project picker | window.feature: the header picks the project |
| W2 | Setup bar: tools missing on this computer, GitHub sign-in, Check again | `ui/app.ts`, `server/setup.ts` | agents.test.ts: setup check | agents.feature: setup bar; github.feature: setup bar |
| W3 | Safe window: own `wizard://` scheme, strict CSP, no Node in the page, IPC only | `main.ts`, `protocol.ts`, `preload.ts` | checks.test.ts: wizard serves only files…; wizard.test.ts: app finds its UI… | app.feature: wizard://, no Node, strict CSP |
| W4 | Event log: one JSON line per event, modes off, local, research | `server/log.ts` | wizard.test.ts: lead's gate… log records who decided | notes.feature: local, off, research with consent |
| W5 | Waiting for you: count in the header, jump to it, desktop notification | `ui/attention.ts`, `ui/app.ts` | ui.test.ts: the header counts what waits… | approvals.feature (Waiting for you: 1) |
| W6 | Retro scrollbars: 16px, bevelled thumb and arrow buttons, vertical and horizontal | `ui/styles/_controls.scss` | ui.test.ts: an open thread can be closed… retro scrollbars | window.feature: the header picks the project (16px bar) |
| W7 | Set up a new factory: Welcome window link, then six steps (your code or clone, tools with Install and npx Repair, questions from `copier.yml` and the first project, the setup run with log, Try again and Undo, agent sign-in, check and share with commit or draft PR); same steps as `factory setup` | `welcome.ts`, `setup-window.ts`, `ui/setup.ts`, `ui/setup-form.ts`, `ui/setup-run.ts`, `ui/tools.ts`, `server/setup-flow.ts`, `server/setup-project.ts`, `server/setup-run.ts`, `server/tool-install.ts`, `src/setup/` | setup.test.ts; setup-run.test.ts | setup.feature; app.feature: Set up a new factory; copier.feature: factory setup |
| D1 | Desktop and taskbar: an icon per page, page keys, open on the last page used | `ui/desktop.ts`, `ui/pages.ts`, `ui/app.ts` | ui.test.ts: the Wizard opens on the hash page… | window.feature: the taskbar opens the Desktop… |
| D2 | Today window: what waits, open threads, Get started | `ui/welcome.ts`, `ui/attention.ts` | ui.test.ts: first-run steps… Today lists open threads | approvals.feature (Open it); agents.feature: Today shows the first-run steps |
| D3 | Workbench: the lead and threads in two columns | `ui/app.ts`, `ui/styles/_layout.scss` | ui.test.ts: … a two-column Workbench | window.feature: the Workbench has the lead and threads |
| D4 | Settings and Help pages: log mode, agents, keys, version and links | `ui/settings.ts`, `ui/about.ts` | ui.test.ts: … log text | window.feature: Settings and Help pages |
| D5 | Motion: 11 small animations tied to real states, the boot screen at start, the screen switch-off on close, the bomb box when a thread stops for good, the Motion setting, off with reduced motion | `ui/motion.ts`, `ui/boot.ts`, `ui/bomb.ts`, `ui/styles/_motion.scss`, `ui/styles/_boot.scss`, `ui/styles/_bomb.scss` | motion.test.ts, ui.test.ts | motion.feature, checks.feature |
| D6 | Arrange the taskbar and Desktop: drag, Alt+arrows or the right-click menu to move a button or icon, the X on hover, Delete or middle-click to remove a button, Desktop stays first and flashes on a wait without Workbench, Ctrl+1 to Ctrl+9 follow the icon order | `ui/taskbar.ts`, `ui/home.ts`, `ui/popmenu.ts`, `ui/desktop.ts`, `ui/app.ts` | ui.test.ts: … taskbar buttons move, icon order | window.feature: Desktop icons move…; taskbar buttons move…; motion.feature (Desktop flash) |
| P1 | Project picker and Project page: description, repos, thread settings, New project | `ui/header.ts`, `ui/project.ts`, `server/projects.ts` | wizard.test.ts: UI folds projects… | app.feature: Project page; agents.feature: New project |
| P2 | Agent dropdown per project with each agent's state, saved in `project.yaml`, and the project's fixed model; Start lead waits for a ready agent | `ui/agents.ts`, `ui/project.ts`, `ui/lead.ts`, `server/projects.ts` | agents.test.ts: setting a project's agent…; each agent checked on its own (labels, lead blocker) | agents.feature: Agent dropdown…; project-model.feature |
| P4 | Agent box: the picked agent's sign-in status and Sign in (a list when it has several ways) | `ui/agents.ts`, `server/signin.ts` | agents.test.ts: sign-in methods; each agent checked on its own; terminal sign-in | agents.feature: Agent dropdown…; agent-check.feature |
| P5 | GitHub sign-in in the setup bar | `ui/app.ts`, `server/github.ts` | agents.test.ts: GitHub CLI | github.feature (skipped on Windows) |
| P6 | Agent box: API key in the OS secure store, never plain text; not saved without a store | `ui/agents.ts`, `server/choices.ts`, `main.ts` | agents.test.ts: machine-local choices | agents.feature: an API key… still there after a reload |
| P7 | Agent box: local models from Ollama and LM Studio | `ui/agents.ts`, `server/models.ts` | agents.test.ts: local models | agents.feature: Agent dropdown (local: no model server, Model list) |
| P8 | Agent logins in the Wizard's own folder; there the repo is trusted and agents get ripgrep (no warnings at start) | `server/choices.ts`, `server/agents.ts`, `server/agent-env.ts` | wizard.test.ts: agent profiles; agent-env.test.ts | agent-home.feature; agent-tools.feature (Claude); agent-gemini.feature (real Gemini CLI) |
| P17 | Pinned `npx` agents installed once in the Wizard's folder and started with `node` (0.37 s instead of 1.04 s) | `server/packages.ts`, `main.ts` | agents.test.ts: a pinned npx agent starts with node | agent-home.feature: starts with node, without npx |
| P9 | Rules page: the autonomy map | `ui/rules.ts`, `server/factory.ts` | checks.test.ts: desk reads the factory… | review.feature: Rules page |
| P10 | Store page: search, shelves, cards, Add and Remove | `ui/store.ts`, `server/connectors.ts` | connectors.test.ts: the store finds connectors… | store.feature (5 tests) |
| P11 | Host proxy: connectors reach only their own hosts | `server/proxy.ts` | connectors.test.ts: host proxy | connectors.test.ts: feature: proxy |
| P13 | Numbers page: factory metrics from the local log and git, autonomy advice per zone, and repeated mistakes | `ui/numbers.ts`, `server/numbers.ts`, `src/metrics/compute.ts`, `src/metrics/advice.ts`, `src/metrics/lessons.ts` | metrics.test.ts | numbers.feature; cli-run.test.ts: factory metrics, factory lessons |
| P14 | Project page: Check readiness | `ui/readiness.ts`, `server/numbers.ts`, `src/readiness.ts` | readiness.test.ts | numbers.feature: readiness box; cli.test.ts: factory readiness |
| P15 | Triggers page: triggers with on and off, trust stages, latest events, and the night shift's morning report | `ui/triggers.ts`, `ui/morning.ts`, `server/triggers-view.ts`, `server/night.ts` | triggers.test.ts; night.test.ts: morning report | night.feature: Triggers page (skipped on Windows) |
| P16 | Several repos: about line, state, Link folder, Clone, Unlink; each thread under its repo's own rules | `server/projects.ts`, `server/checkouts.ts`, `server/config.ts`, `ui/projects.ts` | projects.test.ts | repos.feature |
| P17 | Context box on the Project page: brief, notes, context files and my notes; sizes, meter, add, edit, remove, Mark reviewed, Share as an issue and draft pull request | `ui/context.ts`, `server/context.ts`, `server/context-edit.ts`, `server/context-share.ts`, `server/mine.ts`, `src/context.ts` | context.test.ts; context-edit.test.ts | context.feature (Share skipped on Windows) |
| P12 | Sign out of agents after idle time or a screen lock, never while one runs | `server/signout.ts`, `ui/state.ts` | agents.test.ts: warns, then signs out… | agent-signout.feature |
| L1 | Start the lead for a project, with its context | `ui/lead.ts`, `server/lead.ts` | wizard.test.ts: lead starts with the project context | agents.feature: lead runs on the project's agent |
| L2 | Chat with the lead: Markdown replies, folded steps that say commands in plain words | `ui/lead.ts`, `ui/items.ts`, `ui/steps.ts`, `ui/doing.ts`, `ui/markdown.ts` | properties.test.ts: folding, plain words; Markdown | agents.feature: steps fold; window.feature: Running tests; Markdown |
| L3 | Lead gate: reads and thread tools only, never code | `server/gate.ts` | wizard.test.ts: lead's gate | approvals.feature: the lead may not run a command |
| L4 | Thread tools for the lead (start, list, read, message, stop, context) | `server/tools.ts`, `server/bridge.ts`, `mcp.ts` | wizard.test.ts: thread tools; MCP server | tools.feature |
| L5 | "Start a thread?" card when approval is ask | `ui/items.ts`, `server/approvals.ts` | wizard.test.ts: new thread waits for an answer | approvals.feature: Decline starts nothing; Start in every startThread |
| L6 | Thread reports in the lead chat | `server/lead.ts`, `ui/items.ts` | wizard.test.ts: UI folds… approval cards | review.feature: Done sends a report |
| L8 | Classify station: Classify new issues button, `list_new_issues` and `classify_issue` tools | `ui/lead.ts`, `server/classify.ts`, `server/tools.ts` | classify.test.ts; wizard.test.ts: thread tools | classify.feature (skipped on Windows) |
| L9 | Several repos for the lead: `repo` and `change` on `start_thread`, linked PRs, Classify across repos | `server/tools.ts`, `server/lead.ts`, `server/changes.ts`, `server/classify.ts` | projects.test.ts; classify.test.ts | repos.feature (gh steps skipped on Windows) |
| L10 | The lead gets the project context at every start (system prompt on Claude), hears when it changed, and picks items for threads | `server/lead.ts`, `server/context.ts`, `server/tools.ts` | context.test.ts; wizard.test.ts: lead starts with the project context | tools.feature: context file, thread picks, change notice |
| L7 | The lead knows if GitHub is signed in, and asks you first | `server/lead.ts`, `server/github.ts` | wizard.test.ts: lead starts with the project context | github.feature: the lead hears the GitHub state (skipped on Windows) |
| T1 | Thread list with state, LOCAL and pending badges | `ui/threads.ts`, `server/states.ts` | wizard.test.ts: UI folds… thread states | threads.feature (list line) |
| T2 | Each thread in its own worktree and branch; only the lead starts threads | `server/sessions.ts` | checks.test.ts: desk sessions run an ACP agent… | approvals.feature: no New thread bar |
| T3 | Agent tab: plan, transcript, follow up, Stop, Done | `ui/threads.ts`, `ui/items.ts` | checks.test.ts: UI state folds a thread's events | review.feature: Done |
| T4 | Permission cards in plain words, and the zone gate | `ui/items.ts`, `ui/approve.ts`, `server/gate.ts` | ui.test.ts: approval cards; checks.test.ts: zone gate | approvals.feature: no Always allow |
| T5 | Quiet agent notes and turn timeout | `server/runner.ts` | wizard.test.ts: a quiet agent… | window.feature: quiet agent |
| T6 | Proposal tab: approve or reject with a note | `ui/factory.ts`, `server/factory.ts` | checks.test.ts: proposal decisions | review.feature: approve with a note |
| T7 | Terminal tab: commands the agent ran, read-only | `ui/terminal.ts`, `ui/commands.ts` | ui.test.ts: the Terminal tab shows only commands… | window.feature: Terminal tab |
| T8 | Diff and checks tab: files with zone, Monaco diff, checks, verify findings | `ui/review.ts`, `ui/diff.ts`, `server/review.ts` | checks.test.ts: factory check output | review.feature: files with zone and mode |
| T9 | Open draft PR | `ui/review.ts`, `server/review.ts` | delivery.test.ts: openDraftPr pushes the branch… | duplicates.feature: Open draft PR after auto Verify proves the change (skipped on Windows) |
| T11 | Thread capacity: `max_threads`, queued threads start when one closes | `server/capacity.ts`, `server/sessions.ts` | capacity.test.ts | capacity.feature |
| T12 | Cost per thread: tokens, agent time and the agent's own cost in the header | `server/runner.ts`, `ui/state.ts`, `ui/threads.ts` | usage.test.ts | usage.feature |
| T10 | Why a thread is blocked, in the list and on top of the thread | `ui/blocked.ts` | ui.test.ts: a blocked thread says why | threads.feature |
| T13 | Minimize the open thread: the _ button or a click on its row | `ui/threads.ts` | ui.test.ts: an open thread can be closed again… | window.feature: Terminal tab, then Minimize |
| T14 | Verify screenshots: before and after per page and width, console errors | `server/screenshots.ts`, `capture.ts`, `ui/review.ts` | screenshots.test.ts | verify.feature: before and after screenshots |
| T15 | Night shift: ready issues in safe zones, parked questions, checks and Verify | `server/night.ts`, `main.ts` | night.test.ts | night.feature (skipped on Windows) |
| T16 | Repair loop: failed checks go back to the agent within `repair_tries`; checks that already failed at the start, or a try that changed nothing, go to a person | `server/repair.ts`, `server/sessions.ts` | repair.test.ts | checks.feature: already failing at the start |
| T17 | Verify station: a verifier thread checks the commit in its own worktree and gives a verdict with findings | `server/verify.ts`, `ui/review.ts` | verify.test.ts: a verifier thread checks the commit… | verify.feature: Verify starts a verifier thread |
| T18 | Checks tied to a commit; after a turn only related tests run, Run all checks runs the full suite | `server/checks.ts`, `server/related.ts` | verify.test.ts: a check run names its commit; related tests | checks.feature: after a turn only related tests run |
| T19 | Duplicate check: a thread on an issue with an open thread or PR is refused and says which | `server/duplicates.ts`, `server/tools.ts` | duplicates.test.ts | duplicates.feature: refused and says which (skipped on Windows) |
| T21 | Triggers: poll GitHub, gate, trust stages, classify or start, checks, Verify, draft PR | `server/poll.ts`, `server/admit.ts`, `server/trigger-run.ts`, `server/trigger-deps.ts` | poll.test.ts; admit.test.ts; trigger-run.test.ts | triggers.feature (skipped on Windows) |
| T22 | Review loop: Verify reviews the PR, the thread fixes, max `review_rounds`, then `needs-human` | `server/rounds.ts`, `server/trigger-run.ts` | rounds.test.ts | triggers.feature: a clean review round |
| T20 | Deliver page: deploy, smoke check, and a rollback that asks a person | `server/deliver.ts`, `ui/deliver.ts` | delivery.test.ts: a good deploy runs before, deploy and smoke… | deliver.feature: deploys from the Deliver page |
| T21 | Proof criteria: Verify gets C1, C2 and so on from the issue, the proposal and domain examples | `server/criteria.ts`, `server/handover.ts` | criteria.test.ts | verify.feature: the verifier sees the criteria |
| T22 | Red then green: the change's tests run on the base commit, to show they test the change | `server/redgreen.ts`, `server/handover.ts` | redgreen.test.ts | verify.feature: a real test goes red then green |
| T23 | Proof lines: the Wizard checks each test, run, shot and story the verifier names | `server/proof.ts` | proof.test.ts | verify.feature: the proof record after Verify |
| T24 | Proof record and gate: no proof, no draft PR, unless a person gives a reason; gaps get a label | `server/proofrecord.ts`, `ui/review.ts` | proofrecord.test.ts | verify.feature: without proof the draft PR waits |
| T25 | Proof on the PR and in Diff and checks: a row per criterion | `server/proofrecord.ts`, `ui/review.ts`, `ui/state.ts` | proofrecord.test.ts: the PR body gets a Proof table | verify.feature: proof rows show |
| T26 | Storyboards: the Wizard plays the verifier's click and expect steps against the app | `server/storyboard.ts`, `capture.ts` | storyboard.test.ts | verify.feature: a storyboard counts as proof |
| T27 | Mutation testing on changed files, opt-in | `server/mutation.ts` | mutation.test.ts | verify.feature: a stand-in tool scores the changed file |

Paths are under `wizard/`.

## Gaps

Features with no feature test: none. Every feature has a unit test.

All of this is tracked under #177:

- #187 agent profiles and sign-in status (P6 done in #503)
- #435, #437, #439, #442 and #444 added the feature tests for T9, L3, L5, L4, W3, W4 and L7
- W1 and T7 got unit tests in #547

## Things found while mapping

- An opened step group in the transcript has large empty gaps between steps (#346, see the lead chat screenshot).
- The threads panel used to have a New thread bar that skipped the project's agent, connectors and approval setting. #320 removed it, so only the lead starts threads.

## Open work that changes this map

- Issue-to-PR loop with triggers (#78, #79, #89), proposal next

Update this page in the same pull request as the change.
