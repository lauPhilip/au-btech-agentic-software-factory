# Proposal: adopter docs

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-10
- **Status:** approved

## Problem

A company should be able to adopt the factory without talking to us. Today the docs are written for people who already know the project: the README has one command block, `docs/adoption-guide.md` assumes Copier, uv and the stations are familiar, and nothing explains who does what, what the words mean, or what to do when a step fails. Issue #106, part of #105.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| Diátaxis | https://diataxis.fr | Four kinds of page: tutorial, how-to, reference, explanation | CC-BY-SA |
| GitHub Spec Kit docs | https://github.github.com/spec-kit/ | One quickstart page, then deeper pages | MIT |
| Copier docs | https://copier.readthedocs.io | How to explain copy and update | MIT |
| AWS CardDemo | https://github.com/aws-samples/aws-mainframe-modernization-carddemo | COBOL/CICS sample app, for a worked example | Apache-2.0 |
| eShopOnWeb | https://github.com/dotnet-architecture/eShopOnWeb | Older .NET web shop, for a worked example | MIT |

## Options

1. **Diátaxis set of small pages:** a docs index by role, a Windows tutorial, a worked example, how-to guides, a glossary, roles and an FAQ. Each page has one job and fits one small PR. Cost: about 8 PRs.
2. **One long handbook:** everything in `docs/adoption-guide.md`. Fewer files, but hard to read, hard to keep current, and every change touches the same file.
3. **Do nothing:** adopters ask the maintainer, so the template does not work on its own.

## Recommendation

Option 1. The pages, each its own issue and PR:

| Page | Kind | Issue |
| --- | --- | --- |
| `docs/README.md`: where to start, by role | Index | #307 |
| `docs/getting-started-windows.md`: clean machine to first draft PR | Tutorial | #107 |
| `docs/example-brownfield.md`: the factory on a real legacy codebase | Tutorial | #108 |
| `docs/adoption-guide.md`: rollout plan in phases, week by week | How-to | #310 |
| `docs/roles.md`: owner, zone owner, domain expert, developer, agent | Explanation | #309 |
| `docs/glossary.md`: station, zone, level, gate, lead, thread, connector | Reference | #308 |
| `docs/faq.md`: questions and fixes for common errors | Reference | #312 |
| `docs/connect-microsoft.md`: SharePoint, Power BI and Power Platform through an in-house connector | How-to | #324 |
| macOS and Linux notes in the getting-started page | How-to | #110 |

The Factory Wizard feature map (every screen and what it does) is written in its own workstream. The docs index links to it.

Testing the Windows guide (#109) needs a real Windows machine. A CI job on `windows-latest` can run the scripted steps (install, Copier copy, `factory check all`) on every PR, so the guide does not rot. One manual run by a person covers the rest: signing in and clicking through the Wizard.

## Zones and autonomy

Touches `docs/` and `specs/` (zone docs, level 3), the README link (docs), and for the smoke test `.github/workflows/` (governance, level 1, human review). No new access.

## Open questions

- [ ] Worked example: eShopOnWeb (.NET, builds on Windows, common in companies) or CardDemo (COBOL, closer to the research on legacy systems, but cannot run without a mainframe runtime)? Recommended: eShopOnWeb first.
- [ ] Windows test: CI smoke job plus one manual run by Lau? Recommended: yes.
