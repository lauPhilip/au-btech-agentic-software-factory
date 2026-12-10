# Proposal: Simplify the README and drop the setup steps

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-10
- **Status:** approved (by the maintainer in the lead chat)

## Problem

The README gives setup steps for a project that is still being built, so readers may try to use it before it is ready. It should say what the project is and nothing more. No GitHub issue exists yet: `gh` was not authenticated for the lead or for this agent.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| Current README | [README.md](../../README.md) | Logo, title, badges, tagline, Contributing and License sections | Apache-2.0 |

## Options

1. **Trim the README:** keep the header, a short "What this is", a line saying it is in active development, Contributing and License. Remove "Try it" and "Brand". One file, low risk; setup steps return when the project is ready.
2. **Leave it as it is:** readers keep following setup steps for an unfinished project.

## Recommendation

Option 1. It is a small documentation change and matches the project's current state.

## Zones and autonomy

Touches only `README.md` and this proposal, both in the `docs` zone (level 3, gate: ci). No extra access needed.

## Open questions

- [x] Scope approved by the maintainer in the lead chat.
