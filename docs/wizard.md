# Factory Wizard

Factory Wizard is a desktop app for running coding agents on a repository under the factory's rules. You watch the agent work and answer what the autonomy map does not allow. You review its proposal and diff next to the factory checks, and you open a draft pull request. It is a cockpit, not an editor, so keep your usual editor for writing code by hand.

Factory Wizard was called Factory Desk until December 2026. The design decisions are:

- [specs/desk/proposal.md](../specs/desk/proposal.md), the original local app
- [decision 0002](../factory/decisions/0002-desk-zone.md), the zone
- [decision 0003](../factory/decisions/0003-factory-wizard.md), the Electron + Lit desktop app and the rename

## Start it

You need:

- Node 22+ and git
- for Claude Code, a signed-in Claude account or `ANTHROPIC_API_KEY`
- the GitHub CLI (`gh`), only to open pull requests

```bash
npm install
npm run wizard -- --repo /path/to/your/repo
```

On Windows, Mac and Linux you can also install it as a normal program. See [install.md](install.md). The processes it starts (agents, git, gh) run without a terminal window of their own (`wizard/server/consoles.ts`).

While you work on the Wizard itself, `npm run wizard:dev` opens it and rebuilds when you save a file. A change under `wizard/ui/` reloads the window; any other change restarts the Wizard.

Without `--repo`, the Wizard opens the folder you run it from if it is a factory repo, else the last repo you used. The first time, it asks you to pick a folder. It must have a `factory/` folder. The last 5 repos are kept in the Wizard's own folder on your machine.

The Wizard builds its UI and opens its own window. Nothing listens on a network port. The window talks to the agent process over Electron IPC, through a preload bridge that only sends and receives Wizard events. The page itself is sandboxed and has no Node access.

On npm 11 and later, `allowScripts` in `package.json` approves the install scripts of Electron and esbuild, so that `npm install` downloads the Electron binary.

## How it works

For every feature, how each part of the window works and which tests cover it, see the [feature map](wizard/feature-map.md).

The Wizard opens on the Desktop, with an icon per page and a Today window. Pick the project in the header.

1. **Pages:** the Project page shows the picked project, its agent and its repos. The Rules page shows the autonomy map. The Store page lists the connectors, so you can add them to the project. See [Connectors](connectors.md). The Numbers page shows the factory's measures, the same as `npm run factory -- metrics`. See [Metrics](metrics.md).
   The Triggers page shows your triggers, the trust stage per zone and the last night shift's morning report. The Workbench holds the lead and the threads.
2. **Lead:** start the lead and tell it what you want. The lead reads the project context, plans, and starts threads. It never edits code itself. If the project says `approval: ask`, you get a "Start a thread?" card first. When a thread finishes a step, the lead gets a short report. **Classify new issues** asks the lead to run the Classify station: it reads open GitHub issues with no verdict yet and gives each one a verdict (ready, needs-info or out-of-scope), labels and zones. The Wizard writes the labels with your `gh` sign-in, only from `classify.labels`, and posts the lead's question on needs-info issues.
3. **Threads:** each thread is one task in its own branch (`wizard/<words>-<id>`) and git worktree under `.factory/worktrees/`. Only the lead starts threads, so each one uses the project's agent, connectors and approval setting. A thread has a state: queued, working, waiting for you, review ready, blocked, idle, done or stopped. Done closes the thread to keep its context small. Only `max_threads` threads run at once (default 3); more wait as queued and start, oldest first, when one closes. The thread header shows what the thread cost so far: tokens (when the agent reports them), agent time, and money only when the agent sends a cost. A blocked thread says why in one line, and the header shows "Waiting for you" with a desktop notification when an approval waits.

   **No duplicate work.** When a thread's task names an issue (`#12`), the Wizard first looks for an open thread or open pull request on the same issue. If it finds one, the thread does not start and the message says which one to continue. Open draft PR does the same check. If a proposal for the issue is already in `specs/`, the thread is told to build on it. Open pull requests are read with the GitHub CLI; without it, only threads are checked.

Open a thread to see these tabs:

- **Agent:** what the agent says and does, and its requests. The rules answer each request from `factory/autonomy.yaml`:

  | Tool kind | manual zone | auto zone |
  | --- | --- | --- |
  | read, search, think | on its own | on its own |
  | edit, delete, move, execute | asks | on its own, unless sensitive |
  | fetch, anything else | asks | asks |

  The strictest zone wins, so one file in a manual zone makes the call ask. Sensitive calls always ask you. These are paths outside the worktree, edits without a path, irreversible connector tools and commands on `sensitive_commands`. Tools on a deny list are refused.
- **Proposal:** approve or reject the agent's `specs/<change>/proposal.md`, with an optional note.
- **Terminal:** the commands the agent ran, read-only.
- **Diff and checks:** changed files with their zone and mode, and a side-by-side diff. It also shows the check results and the commit they ran on. Open draft PR works once every file is committed and every check passes at the latest commit. Merging stays with people on GitHub. See [Verify loop](#verify-loop).

## Verify loop

Checks, verification and fixes run on your computer, inside the Wizard. GitHub CI stays as a backstop.

1. **Checks after each turn.** The Wizard runs the `checks:` commands from `factory/wizard.yaml` in the thread's worktree, for example lint, types, tests and `factory check all`. A result only counts for the commit it ran on. If the agent or you change a file afterwards, the tab says "Out of date". The commands come from your main checkout, so an agent cannot weaken its own checks. Each clean run is saved as CTRF in `.factory/results/<commit>-<scope>.json`. A step that failed and then passed on the same commit is marked flaky.
2. **Related tests first.** After a turn, a check with a `related:` command runs only the tests that import a changed file. Changes to package or config files run everything. **Run all checks** and **Open draft PR** always run the full suite.
   A check with `stage: pr`, such as a slow scan of the whole repo, skips the turns. It runs only with the full suite.
3. **Repair loop.** When checks fail, the Wizard sends the failing output back to the agent, up to `repair_tries` times (default 3). It stops early and asks a person when:
   - a check could not run
   - a governance check (autonomy, connectors, projects) or a check with `on_fail: person` fails
   - a fix changed nothing
   - a check already failed before the agent changed anything

   The thread then says "Needs a person:" and why.
4. **Verify.** When all checks pass at the latest commit, **Verify** starts a verifier thread in a fresh worktree at that commit. It follows `skills/verify`, never sees the author's conversation, and ends with "Verdict: verified", "not verified" or "not verifiable". The verdict shows with its commit and goes out of date when the commit changes. `verify_agent` picks its agent, for example a different vendor than the author's. The verifier writes each problem as a `Finding:` line with severity, category, file and line. The Diff and checks tab lists them, and a click opens the file. They are saved as SARIF in `.factory/results/<commit>-verify.sarif.json`.
5. **Screenshots.** With `screenshots:` set, a thread that changed UI files also gets screenshots when you press Verify. The Wizard starts your app at the base commit and at the thread's commit. It opens each page at each width (default 1280 and 375) in a hidden window. Diff and checks shows before and after side by side, with the page's console errors. The PNGs stay in `.factory/wizard/evidence/<thread>/`. Each start and each shot waits at most `wait_seconds` (default 60). A step that runs out shows as an error, so Verify never hangs.
6. **Acceptance record.** When you approve or reject a proposal, or open the draft PR, the event log gets an `acceptance` event. It records who, what, which commit, and the checks, verdict and proof behind it.
7. **Proof.** Green checks are not proof that a change works. See [Proof for each change](#proof-for-each-change).

## Proof for each change

Each change must show proof that it does what was asked (ADR-0007). The Wizard checks that proof itself.

1. **Criteria.** The first Verify fixes a numbered list: C1, C2 and so on. The items come from the issue's "Done when", the proposal's "Done when" and the domain examples that apply. With none of these, the prompt's first line is C1. A bug issue also needs a test that fails without the fix.
2. **Red then green.** The Wizard copies the change's new and changed tests onto the base commit. It runs them there with the `related:` command. A test that fails there and passes now is real proof. A test that passes on both is "always green": it does not test the change. In a legacy zone, it pins old behaviour, which counts.
3. **Proof lines.** The verifier ends with one line per criterion:
   - `Proof: C1 test <file>`: a test
   - `Proof: C2 run <command>`: a command it ran
   - `Proof: C3 shot <file>`: a file it saved
   - `Proof: C4 story <file>`: a storyboard (see below)
   - `Proof: C5 gap <why>`: no way to prove it
4. **The Wizard checks each line.** A test must have gone red then green. A run must be in the verifier's own tool calls and have ended well. The Wizard runs it again when the gate would allow it in an auto zone. Otherwise it is "seen, not replayed". A shot must exist and gets a hash. A missing or failed line is a gap.
5. **Proof record.** The result goes to `.factory/results/<commit>-proof.json` and the `proof.checked` event. Diff and checks shows one row per criterion. Status is **proven**, **gaps** or **not proven**.
6. **The gate.** Without a current proof record, **Open draft PR** waits. You can open it anyway with a reason, which the log keeps as `proof.override`. With gaps, the PR opens with the `done-with-gaps` label. Auto runs (night shift, triggers) stop before the PR instead. The PR body gets a Proof table and a Gaps list.
7. **Auto Verify.** In a thread whose changed files are all in auto zones, Verify starts by itself once all checks pass.

### Storyboards

For a UI change, the verifier can write a short storyboard and cite it with `Proof: C1 story <file>`:

```yaml
page: /refunds
steps:
  - click: Refund
  - type: { into: Amount, text: "10" }
  - expect: Refund sent
```

The Wizard starts your app with the `screenshots:` command. It plays the steps in a hidden window and saves a shot after each one. A text that never shows fails the story, so it is a gap.

### Mutation testing

Mutation testing checks that your tests notice when the code changes. It is off by default, since it is slow on a laptop. To turn it on, add your tool's command to `factory/wizard.yaml`:

```yaml
mutation:
  run: npx stryker run --incremental --mutate {files}
  report: reports/mutation/mutation.json
  min_score: 60
```

`{files}` gets the changed source files. The report must use the mutation-testing-elements format, which Stryker JS and Stryker.NET write. A file under `min_score` shows as low in the Proof section. It never blocks a PR.

## Night shift

People shape the work by day; agents work the ready queue at night. It is off by default. Turn it on in `factory/wizard.yaml`:

```yaml
night_shift:
  enabled: true
  start: "22:00"
  end: "06:00"
  max_issues: 3   # per night
```

Leave the Wizard running on a PC that stays on. The window may be closed (see [Keep jobs running](#keep-jobs-running)). Between `start` and `end` the Wizard:

- takes open issues that Classify marked ready, when all their zones are auto
- skips the other issues and says why
- starts one thread per issue, up to `max_issues` and within `max_threads`
- denies every permission question and keeps it for the morning, since nobody is there to answer
- runs all checks when a thread finishes, then Verify
- stops before a pull request: opening it is your step in the morning
- cancels running turns at the end time and keeps the PC awake until then

In the morning, the **Triggers** page shows each night thread with its issue, state, checks, verdict, cost and parked questions. It also lists the issues it skipped.

Idle sign-out waits for the night shift. While ready issues wait for tonight, or the shift runs, the Wizard stays signed in. The night shift needs the event log on, because it reads Classify's zones from it.

## Triggers

A trigger lets the factory pick up new GitHub issues by itself. The night shift is one trigger, named Night. See [ADR-0006](../factory/decisions/0006-issue-triggers.md).

```yaml
triggers:
  - name: Team issues
    on: issue.opened     # or issue.labeled, schedule
    from: write          # who may start it: write, triage or label
    label: factory       # the label for from: label
    then: start          # or classify: label it and stop
    max_a_day: 5
    stop_at: review      # or verify: stop before a pull request
    review_rounds: 3
```

Don't automate a bad loop. A trigger starts work only where the factory has proven itself:

- The Wizard asks GitHub every 2 minutes while it runs. Unchanged answers cost nothing.
- Only issues from people with write access count. With `from: label`, someone with triage access adds the label.
- Edits to an issue never start it again. `max_a_day` caps the work, and the STOP file stops all.
- Each zone has a trust stage. High means 8 of the last 10 Verify verdicts passed with full proof.
- Factory means high and the zone is auto. Only zones at the factory stage start threads.
- Other issues only get Classify's labels and a reason.
- A trigger pauses itself after 2 Verify rejects in a row, or when a triggered pull request is reverted.

With `stop_at: review`, a verified thread opens a draft pull request that says "Closes #N". Then a review loop runs:

- A new Verify reviews the pull request, and the thread fixes its findings.
- A clean round ends the loop.
- After `review_rounds` rounds, the loop stops, adds the `needs-human` label and says why.

The **Triggers** page lists each trigger with a Turn on or Turn off button. The button edits `factory/wizard.yaml` and keeps its comments. The page also shows the trust stage per zone and the latest trigger events. The Today window on the Desktop says which triggers are on or paused.

A trigger can also be a tool job: it calls one connector tool every few minutes, with no agent. See [Your own tools and tool jobs](tools.md).

## Keep jobs running

Tool jobs, triggers and the night shift run inside the Wizard. When one of them is on, closing the window does not quit the Wizard. It keeps running with a tray icon. The first time, a notice says so.

- Click the tray icon, or **Open Factory Wizard** in its menu, to get the window back. **Quit** stops the Wizard and every agent.
- Starting the Wizard again opens the window of the one that runs. Only one runs per user, so jobs never run twice.
- With the window closed, a notice tells you when a thread waits for your OK or asks a question. Click it to open the window.
- On the **Settings** page, turn off **Keep jobs and triggers running** to make closing quit again.
- Turn on **Start at login, with no window** to start the Wizard in the tray when you sign in. It needs no admin rights. It works in the installed app, not from a checkout or the Store app.
- The PC must stay on and you must stay signed in to it. Jobs stop when you sign out of Windows or shut down.
- Idle sign-out works as with the window open. Tool jobs need no agent sign-in, so they keep running after it.
- Linux desktops with no tray area (plain GNOME) show no icon. Start the Wizard again to open its window.

The switches are kept on this computer, in `background.json` in the app's data folder.

The data folder is `%APPDATA%\Factory Wizard` on Windows (`~/.config/Factory Wizard` on Linux, `~/Library/Application Support/Factory Wizard` on Mac). Run from a checkout (`npm run wizard`), it is `Factory Wizard Dev` in the same place. So the installed app and a checkout never share one. If you start a second Wizard on the same folder, it prints `Factory Wizard already runs on <folder>. Opened its window instead.` and quits. Two Wizards on one folder would clash over its cache (`Unable to move the cache` in the log).

## Settings

`factory/wizard.yaml` sets:

- the agents you can use, and the default: any [Agent Client Protocol](https://agentclientprotocol.com) agent, pinned to a version. See [Choose an agent](agents.md) for Claude, Codex, Gemini and local models
- the worktree folder
- the branch prefix
- the event log
- `max_threads`: how many threads run at once on this install. Use 1 for a slow local model
- `classify`: the labels the lead may add in the Classify station, and the verdict labels
- `checks`, `repair_tries`, `verify_agent` and `screenshots` for the [verify loop](#verify-loop)
- `mutation` for opt-in [mutation testing](#mutation-testing)
- `night_shift` for the [night shift](#night-shift)
- `triggers` for [triggers](#triggers)

Before agents work in a repo, check it is ready: **Check readiness** or **Try each check** on the Project page, or `npm run factory -- readiness --run` in a terminal. It lists what would block an agent. Examples are no tests check, a missing tool, a check that already fails, or secret files in git.

## Event log

`event_log` in `factory/wizard.yaml` has three modes:

| Mode | What it does |
| --- | --- |
| `off` | Writes nothing |
| `local` (default) | Writes every event to `.factory/wizard/<session>.jsonl` for your own review |
| `research` | Same, plus your participant code, after you say yes on first start |

Each line follows `factory/events.schema.json`. It says what happened and who decided: `human`, `agent`, `gate` (the autonomy map), `config` (`factory/permissions.json`) or `wizard`. Gate decisions also carry the rule, zone and mode.

The folder is git-ignored and nothing is sent anywhere. To take part in a study, see [Research use](research.md).

## Not yet

- A shell for people inside the Wizard, because it would bypass the zone gate
- Editing the autonomy map from the UI
- A packaged installer (#61)
