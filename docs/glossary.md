# Glossary

The words the factory uses, in one or two lines each.

| Word | Meaning | More |
| --- | --- | --- |
| Agent | A coding tool that plans and makes changes in several steps, such as Claude Code, Codex or Gemini CLI | [Choose an agent](agents.md) |
| Autonomy mode | How far an agent may go in a zone before it stops for a person. In `manual`, a person approves each edit and command. In `auto`, the agent goes ahead but still asks on sensitive things. Most zones start in manual | [Adoption guide](adoption-guide.md) |
| Autonomy map | `factory/autonomy.yaml`: the zones of your codebase, with an owner, a mode and gates for each | [Adoption guide](adoption-guide.md) |
| Check | An automated test of a rule, such as "at most 8 files per pull request". Run them all with `npm run factory -- check all` | [rules/](../rules/) |
| Connector | A small program you build that lets agents reach one of your systems, such as an accounting system | [Connectors](connectors.md) |
| Decision record | A short file in `factory/decisions/` that says what was decided, by whom and why. Needed to switch a zone to auto | [decision 0005](../factory/decisions/0005-two-autonomy-modes.md) |
| Domain expert | The person who knows how a system or business process really works. Decides how connector tools are classified | [Roles](roles.md) |
| Draft pull request | How an agent hands over its work. Only a person can mark it ready and merge it | [Review rules](../rules/review.md) |
| Gate | Something that must pass before work moves on, such as CI, a human review or the zone owner's approval | [Stations](../factory/stations.md) |
| Lead | In Factory Wizard, the agent you talk to about a project. It plans and starts threads, but never edits code | [Factory Wizard](wizard.md) |
| Legacy zone | A zone marked `legacy: true`, with extra rules: tests that pin down today's behaviour before any change | [rules/legacy.md](../rules/legacy.md) |
| Project | In Factory Wizard, a folder in `factory/projects/` with one or more repos and the context agents need | [Factory Wizard](wizard.md) |
| Proposal | `specs/<change>/proposal.md`: the problem, what can be reused, options and a recommendation. A person approves it before any code | [specs/](../specs/README.md) |
| Rule | A team convention in `rules/`, each with the check that enforces it | [AGENTS.md](../AGENTS.md) |
| Skill | A reusable procedure for agents in `skills/`, such as how to write a proposal | [skills/](../skills/README.md) |
| Station | One step of the work: classify, propose, specify, implement, verify, review and merge | [Stations](../factory/stations.md) |
| Thread | In Factory Wizard, one task done by one agent in its own branch and folder | [Factory Wizard](wizard.md) |
| Zone | A part of the codebase, set by file paths, with one owner and one autonomy mode | [Adoption guide](adoption-guide.md) |
| Zone owner | The person who approves changes in a zone, set in `factory/autonomy.yaml` and `CODEOWNERS` | [Roles](roles.md) |
