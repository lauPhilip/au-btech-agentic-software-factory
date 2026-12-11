# Projects column

The left column: pick a project and set up everything around it. Back to the [feature map](feature-map.md).

![The Project tab with the Agent box](img/projects-tabs.png)

The tabs are Project, Rules, Store, Numbers and Deliver. Agents are set up in the Project tab; GitHub in the setup bar at the top.

## Project list (P1)

Code: `wizard/ui/projects.ts`, `wizard/server/projects.ts`

Every folder in `factory/projects/` with a `project.yaml` is one project. Click one to make it the project the lead works on. With no projects, the list says to add one in `factory/projects/`.

Below the list are the tabs.

## Project tab (P1, P2)

Shows what is in `project.yaml`:

- the description
- the repos, with the main one marked. Each shows its `about` line and its state here (see [Several repos](#several-repos-p15))
- **Agent:** one dropdown with every agent from `factory/wizard.yaml` and its state, like `claude (default) · signed in` or `codex · not signed in`. Any agent can be picked; its setup shows right under it (see Agent box). Your pick is written to `project.yaml`, keeping its comments, so commit it to share it. Start lead stays off, with "Set up codex in the Project tab first.", until the agent is ready.
- **Model:** shown only when the project fixes one with `model:`. It wins over the model picked under the agent.
- **Threads:** whether new threads ask you first (`approval: ask`) or the lead decides (`auto`), where they run, and the most that may be open at once

## Several repos (P15)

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

## Rules tab (P9)

Code: `wizard/ui/factory.ts`, `wizard/server/factory.ts`

The autonomy map from `factory/autonomy.yaml`: the default level, then each zone with its paths and its level from 0 to 5 as a bar. Legacy zones are marked. It is read-only; change the file in a pull request.

## Store tab (P10, P11)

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

## Tests

- Unit: `test/wizard.test.ts` (UI folds projects), `test/agents.test.ts` (sign-in, GitHub, local models, choices, project agent, sign-out), `test/checks.test.ts` (reads the factory), `test/connectors.test.ts` (store filter, proxy)
- Feature: `test/feature/agents.feature.test.ts`, `project-model.feature.test.ts`, `agent-signout.feature.test.ts`, `agent-check.feature.test.ts`, `agent-home.feature.test.ts`, `github.feature.test.ts`, `store.feature.test.ts`
- Collapse (P3): `test/ui.test.ts` (thin strip in the styles), `test/feature/window.feature.test.ts` (strip under 60px, kept across a reload)
- Several repos (P15): `test/projects.test.ts`, `test/feature/repos.feature.test.ts`
- No feature test yet for API keys (P6), local models (P7) or the Rules tab (P9)
