# Changelog

What changed in each version of the template and Factory Wizard. Newest first. Each line links to its issue or pull request on GitHub.

## Unreleased

The Wizard installs its own updates (#195):

- **Update now** downloads a new version and checks the file. **Restart to update** installs it and starts again, on Windows and Linux. Nothing installs without a click.
- Mac and Store keep the Download button. Each release carries the update files (`latest.yml`, `latest-linux.yml`).

Mac and Linux installers (#937):

- Factory Wizard for Mac (Apple silicon `.dmg`) and Linux (`.deb` and AppImage), built, installed and tested in CI and published with each release.
- On Mac and Linux the installed app reads PATH from your login shell, so Node, git and gh from Homebrew or nvm are found.

Wizard upkeep (#893):

- Factory Wizard runs on Electron 45. Electron 42 no longer gets security fixes.
- Saved API keys use the async OS secure store. The old sync calls go away in Electron 46.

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

Safer agent installs (#301):

- The Wizard installs pinned agents with `npm ci` from `factory/agents.lock.json`, so every package is checked by hash.

Docs:

- The Wizard feature map lists Verify, related tests, the duplicate check and the Deliver page (#426).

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
