# Changelog

What changed in each version of the template and Factory Wizard. Newest first. Each line links to its issue or pull request on GitHub.

## 0.2.1

Highlights:

- Set up a new factory from the Welcome window, with no terminal (#1115).
- Setup works on a clean PC: tools first, a Sign in to GitHub button, and your git name and email asked when git lacks them.
- Write tools for Billy, Zendesk, Odoo, QuickBooks, Xero and Shopify, off until you turn them on.
- A Wizard started from a checkout uses its own data folder.

Set up a new factory (#1115):

- **Set up a new factory** in the Welcome window opens six steps: Tools, Your code, Questions, Set up, Agent, Check and share (#1207, #1247, #1248).
- Setup copies the factory with Copier on a branch `factory-setup`, runs `factory init` and the checks, and shows a log with **Try again** and **Undo**.
- Check and share commits, and can open a draft pull request.
- The getting started guide starts with the Wizard (#1249).
- Tools come before Your code, since a clean PC has no git or GitHub CLI yet (#1264).
- The Tools step has a **Sign in to GitHub** button for cloning and pull requests (#1265).
- Check and share asks your name and email for git when it has none, filled in from GitHub (#1266).

Connectors:

- Write tools for Billy (#1261), Zendesk (#1263), Odoo (#1273), QuickBooks (#1267), Xero (#1269) and Shopify (#1271). Writes stay off until you turn them on, and a person approves each call.
- Proposal for write tools on the newer connectors (#1270).

Wizard:

- `npm run wizard` uses its own data folder, `Factory Wizard Dev`, and a second start says which Wizard already runs (#1262).
- Long lines in the lead chat wrap instead of widening the window (#1280).

## 0.2.0

Highlights:

- Read-only connectors for 17 more business systems, and write tools for seven that ask a person first.
- The Wizard installs its own updates on Windows and Linux, after you click Update now.
- Mac (Apple silicon) and Linux installers next to the Windows one.
- Issue triggers: a new GitHub issue can start a thread that opens a draft PR, with trust stages and a Triggers page.
- Proof for each change: red then green tests, proof lines per "Done when", and a proof gate before a draft PR.

The Wizard installs its own updates (#195):

- **Update now** downloads a new version and checks the file. **Restart to update** installs it and starts again, on Windows and Linux. Nothing installs without a click.
- Mac and Store keep the Download button. Each release carries the update files (`latest.yml`, `latest-linux.yml`).

Connectors (#927, #1115, #1220):

- Read-only connectors for Business Central, Salesforce, HubSpot, ServiceNow, Jira and Confluence, SAP S/4HANA, SharePoint, Dinero, SAP Business One, NetSuite, Odoo, Uniconta, Xero, Shopify, Billy, Zendesk and QuickBooks Online.
- Write tools for Jira, ServiceNow, HubSpot, Salesforce, Business Central, Dinero and e-conomic. Writes stay off until you turn them on in the Connect form, and a person approves each call.
- `connector.yaml` lists settings, keys, a check and `rotate_by`. A Connect form takes the settings and keys, and Test connection tries them.
- Sign in with the browser for QuickBooks and Xero's free plan. Keys are encrypted on this PC in the connector vault.
- `factory token oauth` gets OAuth tokens, also with a signed JWT client assertion, and keeps keys a system rotates.
- [docs/connector-keys.md](docs/connector-keys.md) says where to get the keys for each connector.

Keep jobs running when the window closes (#1119):

- Closing the window keeps the Wizard in the tray while a job or trigger is on, so tool jobs and issue triggers go on. Turn it off, or start at login with no window, on the Settings page.
- With the window closed, a system notice says when a thread waits for your OK or asks a question.

Your own tools and tool jobs (#967):

- Add your own script tools in `tools.yaml`; `factory integrations serve` serves them to agents.
- Tool jobs run a tool on a timer with no agent. They show on the Triggers page with Run now.
- A tool job can open a GitHub issue with its result (#1132).
- Guide: [docs/tools.md](docs/tools.md).

Issue triggers (#815):

- A new or changed GitHub issue can start a thread. Turn it on per project in `wizard.yaml` or on the Triggers page.
- Trust stages decide how much a triggered thread may do. A triggered thread opens a draft PR that closes the issue.
- A review loop runs up to 3 rounds, then marks the PR as needing a person.

Proof for each change (#876):

- Each thread gets proof criteria from its "Done when" lines, and Verify checks them.
- Red then green: a change's tests run on the base commit first, to show they fail without the change.
- A proof record per commit, a proof table on the PR, and a proof gate before a draft PR (an override is logged).
- Storyboards show UI changes step by step. Mutation testing on changed files is opt in.

Project context (#836):

- Each project has a brief, notes and rule files (`context_files` in `project.yaml`). The lead gets them and picks what each thread needs.
- Add, edit and remove context in the Context box on the Project page. Share it as an issue and a draft PR.

Code health and lint rules (#802):

- `factory health` with a dead-code ratchet (Knip), near-duplicate hunting in Verify, and an exceptions file for what we keep on purpose.
- Project rules in YAML (`factory check conventions`) with ast-grep examples, and draft lint rules from repeated review findings.
- New ESLint rules: comments only at the top of a file, size rules for functions, no duplicate imports, and type-aware promise and type rules.
- Prettier on changed files, and a pre-push hook with CI's fast checks.

Security checks:

- `factory secrets` scans every commit for keys, and `factory packages` checks new npm packages. Both run in the Wizard and in CI.
- The packaged Wizard turns on Electron fuses and closes the last Content Security Policy gaps.
- Agents may reach NuGet and PyPI by default.

Mac and Linux installers (#937):

- Factory Wizard for Mac (Apple silicon `.dmg`) and Linux (`.deb` and AppImage), built, installed and tested in CI and published with each release, with checksums.
- On Mac and Linux the installed app reads PATH from your login shell, so Node, git and gh from Homebrew or nvm are found.
- Install guide for Mac and Linux in [docs/install.md](docs/install.md).
- A push to main no longer cancels a release build (#1245).

Windows and the Microsoft Store:

- A Microsoft Store package with pixel tiles is built in the installer job. The Store build has no update check of its own.
- What to do when Windows warns about the setup file, and our code signing policy ([docs/code-signing.md](docs/code-signing.md)).

Merge order across repos (#931):

- Proposal: a part of a linked change can't merge before the parts it needs (`specs/merge-order/proposal.md`).
- The lead sets the order with `after`; each part's PR gets `Depends-On:` lines.
- `factory depends-on` and a `depends-on` workflow stay red until those PRs merge. Make it a required check ([docs/merge-order.md](docs/merge-order.md)).
- The Wizard re-runs the check when a part merges.

A new company's first run works (#750):

- `factory init` keeps only the checks your repo can run, and gives each top folder of your code its own zone in your starting mode (manual by default). Our own zones and samples stay out of your repo.
- A check that already fails before any change goes to a person, not back to the agent.
- The first start shows a Welcome window instead of a bare folder picker.
- Get started ticks only what is really done, and each step opens its page.
- Try each check on the Project page runs every check once and says what to fix.
- The lead shows starter tasks and keeps one report line per thread.
- New project fills in the GitHub repo from `origin`.
- Sign in to any agent on the Settings page before you have a project (#1141). A sign-in that is still running no longer gets undone by the idle sign-out (#1142).
- A short `project.yaml` no longer blanks the Project page (#1103).
- `factory init` adds `.factory/` to `.gitignore`, drops the format check when there's no Prettier, and sets the owner on connectors (#1191).
- Copier copies each connector's code and leaves out our own lint files (#1187). `factory health` skips connector files (#1192).
- Try each check no longer runs checks with a literal `{base}` (#1194).
- Setup lists missing tools with an Install button (winget) and repairs a broken npx cache (#1189). `factory setup` holds the setup steps (#1176).

Wizard upkeep (#893):

- Factory Wizard runs on Electron 45. Electron 42 no longer gets security fixes.
- Saved API keys use the async OS secure store. The old sync calls go away in Electron 46.
- Window buttons in our retro look, and clearer digits in the UI font.
- An agent that fails at start shows its error line, and one Start makes one lead.
- A small block ticker replaces "Loading..." text; screen readers still hear the words (#1195).
- Small fixes: the owner for new integrations, "1 run" on the Triggers page, and no git noise in the package check (#1201).

Safer agent installs (#301):

- The Wizard installs pinned agents with `npm ci` from `factory/agents.lock.json`, so every package is checked by hash.

Tests and speed:

- A simulated first agent task on eShopOnWeb runs in Windows CI, also with a small local model.
- Local models get a slim prompt by default, so small models can follow it (#1162).
- `npm run flakes` lists flaky tests from CI; several flaky tests are fixed at the cause.
- `npm run bench` works again, with memory numbers and a soak run.

Docs:

- The Wizard feature map lists Verify, related tests, the duplicate check and the Deliver page (#426).
- A demo GIF of Factory Wizard in the README.

## 0.1.0

The first release, with a Windows installer.

- Factory rules: AGENTS.md, agent skills, a manual or auto mode per code zone, and checks for commits, files and tests (`npm run factory -- check all`).
- Factory Wizard: desktop app (Electron + Lit) with projects, a lead chat that starts threads, approvals checked against the zone gate, review with diffs, and a connector store.
- Event log on this computer by default, with an opt-in research mode and export (`factory export-events`).
- UX audit fixes (#284): plain approval cards, why a thread is blocked, "Waiting for you" count and notices, zoom keys, plain font, keyboard tabs, plain level names, an About window and this changelog.
- Docs for adopters (#105): adoption guide, Wizard guide and research notes.
- The factory CLI installs as a dev dependency straight from git (`npm i -D github:lauPhilip/au-btech-agentic-software-factory#<ref>`), with no build step and no Electron (#430).
- On Windows the Wizard no longer opens a terminal window for each agent, git or gh process it starts.
- `npm run wizard:dev` rebuilds the Wizard on save, reloading the window for UI changes and restarting it for others.
- Windows installer in our look: two short steps, for you only, no admin rights (#737).
- The installed Wizard tells you when a newer version is out, with an Update button on the taskbar. It never installs anything by itself (#739).
- Releases are built, tested and published by the Release workflow (#738).
