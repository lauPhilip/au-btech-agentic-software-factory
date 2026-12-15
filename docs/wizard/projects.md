# Desktop and pages

The Wizard opens on the Desktop, or on the last page you used. Back to the [feature map](feature-map.md).

![The Desktop with its page icons and the Today window](img/desktop.png)

## Desktop and taskbar (D1, D6)

Code: `wizard/ui/desktop.ts`, `wizard/ui/home.ts`, `wizard/ui/taskbar.ts`, `wizard/ui/popmenu.ts`, `wizard/ui/pages.ts`, `wizard/ui/app.ts`

The Desktop has one icon per page. Click an icon, or press Enter on it, to open the page full size.

| Key | What it does |
| --- | --- |
| Arrow keys, Home, End | Move between the icons |
| Ctrl+1 to Ctrl+9 | Open a page by its place on the Desktop |
| Escape | Go back to the Desktop, unless you are typing |
| Alt with an arrow key, Home or End | Move the icon |

You can arrange the icons. They stay in a grid:

- **Move an icon:** drag it onto another icon, or press Alt with an arrow key.
- **Menu:** right-click an icon, or press the Menu key or Shift+F10, for Move left and Move right.

The order is kept on this computer. Ctrl+1 to Ctrl+9 follow it.

The taskbar at the bottom lists the Desktop and every page you opened. The current page and the open pages, in taskbar order, are kept on this computer.

You can arrange the taskbar:

![The taskbar menu on the Numbers button: Move left, Move right, Remove from taskbar](img/taskbar-menu.png)

- **Move a button:** drag it onto another button, or focus it and press Alt+Left or Alt+Right.
- **Menu:** right-click a button, or press the Menu key or Shift+F10, for Move left, Move right and Remove from taskbar.
- **Remove a button:** the small X that shows when you point at it, Delete or a middle-click. This closes the page. It comes back when you open it again.

Desktop always stays first and can't be moved or removed. The Workbench button flashes when something waits for you. If Workbench is not on the taskbar, Desktop flashes instead.

## Today (D2)

Code: `wizard/ui/welcome.ts`

The Today window sits next to the icons. It says how many approvals wait for you. **Open it** goes to the first one on the Workbench.

It also lists the open threads, the ones that wait first. A click opens the thread on the Workbench.

Until the first lead starts, it shows **Get started**: four steps from a fresh install to the first task. A step ticks only when it is really done, and a click opens its page.

## Workbench (D3)

The lead chat on the left and the threads on the right. See [Lead chat](lead.md) and [Threads](threads.md).

## Project page (P1, P2)

Code: `wizard/ui/project.ts`, `wizard/ui/header.ts`, `wizard/server/projects.ts`

![The Project page with the Agent box](img/project-page.png)

Every folder in `factory/projects/` with a `project.yaml` is one project. Pick one in the **Project** list in the header. The lead and every page then work on it.

The Project page shows what is in `project.yaml`:

- the description
- the repos, with the main one marked. Each shows its `about` line and its state here (see [Several repos](#several-repos-p16))
- **Agent:** one dropdown with every agent from `factory/wizard.yaml` and its state, like `claude (default) · signed in`. Any agent can be picked, and its setup shows under it. Your pick is written to `project.yaml`, so commit it to share it. Start lead stays off until the agent is ready.
- **Model:** shown only when the project fixes one with `model:`. It wins over the model picked under the agent.
- **Threads:** whether new threads ask you first or the lead decides, where they run, and how many may be open
- **Context:** what the lead reads at every start (P17, see below)
- **Check readiness:** what in this repo would block an agent (P14)

## Context (P17)

Code: `wizard/ui/context.ts`, `wizard/server/context.ts`, `wizard/server/context-edit.ts`, `wizard/server/context-share.ts`, `wizard/server/mine.ts`, `src/context.ts`

The Context box holds what the lead must know about the project. The lead reads it at every start and restart. Threads do not get it. The lead gives each thread only what it needs, so threads stay small (see [the lead](lead.md#project-context-l10)).

There are four kinds of items:

| Item | Where it lives | Who sees it |
| --- | --- | --- |
| Brief | `factory/projects/<name>/context.md` | The team, in git |
| Notes | `factory/projects/<name>/notes/*.md` | The team, in git |
| Context files | Repo files listed under `context_files` in `project.yaml`, such as `AGENTS.md` | The team, in git |
| My notes | The Wizard's own folder on this PC | Only you |

Pick an item to read it. Brief, notes and my notes can be edited and saved here. Context files are repo files, so edit them in your editor. **Add** makes a note, a my note or a new context file. **Remove** takes an item away. The brief always stays.

The meter shows the size against the cap: 24 KB in all, 8 KB per item. It turns amber at 75%. Save is off when a change would break a cap, and says why. `factory check projects` fails on the same limits. It also fails when a context file is missing, outside the repo, or in a closed zone.

**Mark reviewed** sets `review_by` in `project.yaml` 90 days out. After that date, the lead asks you once whether the context is still right.

Edits to the brief, notes and context files change files in your checkout. **Share** puts them up for review with your git and `gh` sign-in. It opens a small issue. It commits the changed files on top of the default branch, 2 to 3 files per commit. Then it pushes a `context/<project>-<issue>` branch and opens a draft pull request that closes the issue. Your own branch and staged files stay as they are. Share needs 2 to 8 changed files: with one, change another item or Mark reviewed first. My notes never go into git.

New projects list `AGENTS.md` as a context file when the repo has one.

## Several repos (P16)

Code: `wizard/server/projects.ts`, `wizard/server/checkouts.ts`, `wizard/ui/projects.ts`

A project can list several repos. It lives in one of them, the main repo, which is the one the Wizard opens. Give each repo a one-line `about:` so the lead knows what it is:

```yaml
repos:
  - { github: acme/shop-platform, main: true, about: Home repo. Project context and shared docs. }
  - { github: acme/web, about: Storefront, TypeScript. }
  - { github: acme/billing, about: Billing on COBOL. }
```

Each repo shows a state:

| State | Means | Buttons |
| --- | --- | --- |
| linked | Checked out on this computer, with a `factory/` folder. Threads can work there. | Unlink |
| not linked | The Wizard does not know where it is checked out. | Link folder, Clone |
| read only | Checked out, but no `factory/` folder. The lead may read it; threads can't start there until the factory is adopted in it. | Unlink |

**Link folder** asks for the folder of a git checkout. **Clone** asks for a parent folder and runs `gh repo clone`. **Unlink** forgets the path; it deletes nothing. Paths stay in the Wizard's own data folder on this computer, never in the repo.

Each repo keeps its own rules. A thread in a repo uses that repo's `factory/autonomy.yaml`. It takes the checks, repair budget, verifier and branch prefix from that repo's `factory/wizard.yaml`. Its worktree goes under that repo's `.factory/worktrees/`. Agents, allowed hosts, the thread limit, sign-out and the event log come from the main repo.

## Collapse (P3)

The « button in the title bar folds the column to a thin strip, about 40px wide, and » opens it again. The Projects item in the header does the same. The choice is kept for next time.

**New project** opens a short form that writes `factory/projects/<name>/`. It fills in the GitHub repo from the git remote `origin`.

## Agent box (P4 to P8, P12)

Code: `wizard/ui/agents.ts`, `wizard/server/signin.ts`, `wizard/server/choices.ts`, `wizard/server/models.ts`

Under the Agent dropdown you only see setup for the picked agent:

| Part | What it does |
| --- | --- |
| Status | Says whether the agent is signed in and as whom. Each agent is checked on its own with a time limit, so a stuck agent shows "can't start" in the dropdown and its error here, and never blocks the others. |
| Sign in | Shown while the agent is not signed in. One button, or a "Sign in with" list when the agent offers several ways over ACP. A terminal sign-in opens a console window; you finish there. |
| Use an API key instead | Folded. For agents that take a key. The key is encrypted with the OS secure store and saved on this machine only, never in the repo. With no secure store (Linux without a keyring) the Wizard says so and saves nothing. |
| Model | For local agents: the models found in Ollama or LM Studio, with their size. Models too big for the free memory are greyed out. |
| Check again | Asks every agent again. |

GitHub is not in the box. While `gh` is installed but not signed in, the setup bar at the top says so, with **Sign in to GitHub** (runs `gh auth login --web` in a console window). The lead and threads need it to open issues and pull requests.

Each agent keeps its login in the Wizard's own folder, apart from the CLI and other apps, so a login made elsewhere does not count. See [Choose an agent](../agents.md).

**Sign-out (P12):** when nobody has used the computer for `sign_out_after_minutes` (30 by default), or the screen locks (`sign_out_on_lock`), the Wizard closes idle agents, deletes its own agent logins and forgets typed API keys. It warns two minutes before, in the header. It never signs out while the lead or a thread runs; the clock starts when the last one stops. Code: `wizard/server/signout.ts`.

## Triggers page (P15)

Code: `wizard/ui/triggers.ts`, `wizard/ui/morning.ts`, `wizard/server/triggers-view.ts`, `wizard/server/night.ts`

It lists each trigger from `factory/wizard.yaml` with a Turn on or Turn off button. It shows how many issues each took today, and why one paused.
Below are the trust stage per zone and the latest trigger and review events. Last comes the night shift's morning report. See [Triggers](../wizard.md#triggers).

## Rules page (P9)

Code: `wizard/ui/rules.ts`, `wizard/server/factory.ts`

The autonomy map from `factory/autonomy.yaml`. It shows the default mode, then each zone with its paths and mode, and the sensitive commands. Legacy and closed zones are marked. It is read-only, so change the file in a pull request.

## Store page (P10, P11)

Code: `wizard/ui/store.ts`, `wizard/server/connectors.ts`, `wizard/server/proxy.ts`

Every connector module in `integrations/` as a card:

| Part | What it does |
| --- | --- |
| Search | Matches words in the name, description, owner and hosts. |
| All, Draft, Reviewed, Added | Narrow the list. Added shows the connectors in the current project. |
| Card | Name, a draft or reviewed badge, an added badge, the description and how many tools are read, write and irreversible. |
| Open card | Owner, the system it runs against, the hosts it calls, a warning for drafts, and which tools are allowed, ask, always ask or are denied. |
| Add to / Remove from | Writes the connector to `project.yaml` and its tool policy to `factory/permissions.json`, and logs it. |

When a lead or thread runs, each connector reaches the internet only through the Wizard's host proxy, which opens tunnels to the hosts in its `connector.yaml` and nothing else. See [Connectors](../connectors.md).

## Numbers and Deliver pages (P13)

Code: `wizard/ui/numbers.ts`, `wizard/ui/deliver.ts`

Numbers shows the factory's measures from the local event log and git. See [Metrics](../metrics.md). Deliver shows releases and signals after merge. See [Deliver](../deliver.md).

## Settings and Help pages (D4)

Code: `wizard/ui/settings.ts`, `wizard/ui/about.ts`

Settings says the event log mode in plain words and where to change it. It also lists each agent with its state, and the keys.

Settings also has Motion: System, On or Off. System follows your computer's setting to reduce motion. Off stops every animation.

The animations each show a real state:

- The logo puffs smoke while agents work. Stop all dims it.
- Page windows zoom open and closed. The Waiting buttons flash 3 times.
- Checks show a pixel bar while they run. Working threads tick.
- The lead chat has a block caret. A Verify verdict lands like a stamp.
- Plan steps tick off. The open thread has a budget meter.
- A taskbar light shows the connection. The Triggers page fades to dusk.

See `specs/motion/proposal.md` for the full list.

Help shows the version, the licence, links to the docs and the changelog, and the keys. About in the header menu shows the same in a small window.

## Tests

- Unit: `test/ui.test.ts` covers the start page, page keys, Today's thread order, log text and header picker.
- Unit: `test/agents.test.ts` covers sign-in, GitHub, local models, choices, the project agent and sign-out.
- Unit: `test/checks.test.ts` reads the factory. `test/connectors.test.ts` covers the store filter and proxy.
- Feature: `window.feature` covers the taskbar, Desktop keys, header picker and the Project, Settings and Help pages.
- Feature: `approvals.feature` sees a waiting card in Today and opens it. `review.feature` opens the Rules page.
- Feature: `agents`, `project-model`, `agent-signout`, `agent-check`, `agent-home`, `github` and `store`.
- Feature: `numbers`, `deliver`, `night` and `triggers`.
- Several repos (P16): `test/projects.test.ts`, `test/feature/repos.feature.test.ts`
- Context (P17): `test/context.test.ts`, `test/context-edit.test.ts`, `test/feature/context.feature.test.ts`
- No feature test yet for API keys (P6) or local models (P7)
