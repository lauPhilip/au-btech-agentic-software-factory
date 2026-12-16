# Proposal: Set up a factory from inside the Wizard

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-16
- **Status:** approved by Lau on 2026-12-16, with the default answers below

## Problem

Issue #1116, tracking issue #1115. Full write-up: https://claude.ai/artifact/GRGvMcJVqugHTXxneJihKo

To start, a company runs five commands in a terminal: `uvx copier copy`, `npm install` of the factory CLI, `npm pkg set`, `factory init` and `factory health --baseline` (see `docs/example-brownfield.md`). The Wizard's welcome window can only open a repo that already has `factory/`, so it sends new people to a one-hour guide. Most people who would run a factory never open a terminal. Today's run on Lau's PC also found three things that break a first start:

1. You can't sign in to an agent before a project exists, since agent setup lives on the Project page.
2. A short, hand-written `project.yaml` gave a blank Project page (#1102, fix in #1103).
3. A broken npx cache (`%LocalAppData%\npm-cache\_npx`) stopped agents from starting, and the only fix was to delete a folder by hand (#1076 stops it happening, not the repair).

## Fit with intent

- **Verdict:** fits. Goal "Shorter time from issue to merge" starts with a company being able to set up at all. Bet "Local-first factory": setup runs on the PC, no hosted service. Bet "Reuse open standards": we keep Copier, so `copier update` still works.
- **Says no to:** a hosted setup service, and our own copy of Copier.
- **Cheapest test:** the setup screens run the same five commands the guide lists, and a Windows CI job clicks through them on a sample repo.

## Kill criteria

If by 2027-02-01 a person on a clean Windows 11 VM still needs a terminal, or setup takes more than 20 minutes from installer to the first lead chat, stop and improve the written guide instead.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| Copier | https://copier.readthedocs.io/en/stable/reference/cli/ | The copy itself, run with `--defaults --data key=value --vcs-ref <tag>`, so there are no prompts. Keeps `.copier-answers.yml` and `copier update` | MIT |
| uv | https://docs.astral.sh/uv/getting-started/installation/ | `uvx` runs Copier with no Python setup; `winget install --id astral-sh.uv -e` installs it per user | MIT / Apache-2.0 |
| winget | https://learn.microsoft.com/windows/package-manager/winget/ | Install buttons for git, Node, uv and gh, as `docs/getting-started-windows.md` already does by hand | MIT |
| Nx Console Generate UI | https://nx.dev/docs/guides/nx-console/console-generate-command | A form built from the generator's own question file, in Lit. We build ours from `copier.yml` | MIT |
| Backstage Software Templates | https://backstage.io/docs/features/software-templates/ | Steps: questions, then a run log with each action ticked, then links to the result | Apache-2.0 |
| Our own code | `src/init.ts`, `src/health/`, `wizard/server/setup.ts`, `wizard/welcome.ts`, `wizard/server/signin.ts`, `test/demo/eshop-setup.ts` | Init, baseline, tool check, welcome window, sign-in, and the eShop run as a test case | Apache-2.0 |

## Domain examples

None.

## Options

1. **Wizard drives the real Copier through uvx (recommended):** the Wizard asks the questions in a form, then runs `uvx copier copy` with the answers, then our own `factory init` and `health --baseline` (the Wizard already bundles the factory CLI). Cost: 7 small PRs. Risk: needs uv; we add an Install button.
2. **Our own copy in TypeScript:** the installer carries the template files and the Wizard copies them. No uv needed. Risk: we must match Copier's `_exclude` rules and Jinja by hand, and `copier update` may stop working. Goes against "reuse before building".
3. **Do nothing:** keep the one-hour guide. Companies without a developer who likes terminals don't get started.

## Recommendation

Option 1. Add **Set up a new factory** to the welcome window. It opens a six-step setup in the main window:

1. **Your code.** Pick a folder on this PC, or clone from GitHub with gh. The Wizard checks it is a git repo with no unsaved changes, and makes a branch `factory-setup`.
2. **Tools.** git, Node, uv and gh, each with an Install button (winget on Windows, a link on Mac and Linux). A broken npx cache gets a **Repair** button that clears it after you say yes.
3. **Agent.** Pick an agent and sign in here, before any project exists. This also fixes finding 1.
4. **Questions.** Built from `copier.yml`: organisation, owner (filled in from your gh account) and starting mode (manual). Then the first project's name and one line about it. The Wizard writes a full `project.yaml`, so finding 2 can't happen. If it sees .NET, Python or Java, it suggests the package hosts agents need (NuGet, PyPI, Maven) for `agent_hosts`.
5. **Set up.** Runs Copier, adds the factory CLI (only if the repo has a `package.json`), `factory init`, `health --baseline` and `check all`, in a log window, ticking each step. If a step fails, it shows the error line and a **Try again**. **Undo** puts the repo back the way it was, since all work is on the branch.
6. **Check and share.** Shows the files added, the zones from `factory/autonomy.yaml` with their owners, and the check results. **Commit and open a draft PR** (needs gh) or **Commit only**. Then the Wizard opens the repo on the Desktop, with the new project picked.

Built order (2026-12-17): the agent step moved after Set up, as step 5, because sign-in must use the agent settings of the factory it just copied. The steps are now Your code, Tools, Questions, Set up, Agent, Check and share.

The same steps live in a new `factory setup` CLI command, so the terminal path is one command too, and both are tested the same way.

## Zones and autonomy

`wizard` and `tooling` (auto), `docs` (auto). `copier.yml` sits in `governance` (manual), and only PR 6 reads it, without changing it. No connector changes.

## Open questions

Lau said go, so these defaults hold:

- [x] Copy engine: real Copier through uvx (default), or our own copy?
- [x] Missing tools: Install buttons with winget (default), or links only?
- [x] Repos with no `package.json` (.NET, COBOL): local checks use the Wizard's bundled CLI. For the GitHub check, change `factory.yml` to run the CLI with `npx` (default), or add a small `package.json`?
- [x] At the end: commit on `factory-setup` and open a draft PR (default), or leave changes uncommitted?
- [x] Template version: the tag that matches the Wizard's own version (default), or newest `main`?
- [x] Step 1: offer clone from GitHub as well as a local folder (default), or folder only?

## Plan

Tracking issue plus one issue per PR. Every PR has unit tests and extends a feature test.

1. This proposal.
2. `factory setup` core in `src/setup/`: the steps, each with a result and a log; uvx and npm spawned without a shell; CLI command.
3. Tools step: uv in the tool check, Install buttons (winget), npx cache Repair.
4. Agent sign-in without a project (skip if tonight's sign-in fix already covers it).
5. Welcome window button and setup page, steps 1 and 2.
6. Steps 3 and 4: agent, questions form from `copier.yml`, first project, host suggestions.
7. Steps 5 and 6: run log, Try again, Undo, results, commit and draft PR.
8. Windows CI job that clicks through setup on a sample repo with real Copier; docs: getting started uses the Wizard first, terminal second.
