# Changelog

What changed in each version of the template and Factory Wizard. Newest first. Each line links to its issue or pull request on GitHub.

## Unreleased (0.1.0)

Not released yet. Highlights so far:

- Factory rules: AGENTS.md, agent skills, autonomy levels per code zone, and checks for commits, files and tests (`npm run factory -- check all`).
- Factory Wizard: desktop app (Electron + Lit) with projects, a lead chat that starts threads, approvals checked against the zone gate, review with diffs, and a connector store.
- Event log on this computer by default, with an opt-in research mode and export (`factory export-events`).
- UX audit fixes (#284): plain approval cards, why a thread is blocked, "Waiting for you" count and notices, zoom keys, plain font, keyboard tabs, plain level names, an About window and this changelog.
- Docs for adopters (#105): adoption guide, Wizard guide and research notes.
- The factory CLI installs as a dev dependency straight from git (`npm i -D github:lauPhilip/au-btech-agentic-software-factory#<ref>`), with no build step and no Electron (#430).
- On Windows the Wizard no longer opens a terminal window for each agent, git or gh process it starts.
- `npm run wizard:dev` rebuilds the Wizard on save, reloading the window for UI changes and restarting it for others.
