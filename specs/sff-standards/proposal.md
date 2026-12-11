# Proposal: Standard formats from softwarefactory.org (phases E and F)

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-11
- **Status:** approved (Lau, 2026-12-11, with the defaults below)

## Problem

The Software Factory Foundation (https://softwarefactory.org/standards) runs ten working groups and 13 RFCs on how software factories should describe themselves, their issues, tests, reviews, deploys and memory. We checked the template against each one (full comparison: https://claude.ai/artifact/5mp71xgsDrJLp8mQCHMLiH, at main e219fba). We cover every topic in some form, but the factory's output is mostly prose or our own shapes, so other tools cannot read it. Design and accessibility have nothing for adopters yet.

None of the RFCs are final: all are Pre-Draft or Discussion (one Draft), and their detailed design sections are still marked TODO. Tracking issues #484 (phase E) and #485 (phase F).

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| SARIF 2.1.0 | https://docs.oasis-open.org/sarif/sarif/v2.1.0/ | Shape of verify findings; SFF-RFC-0008 must convert to it | OASIS |
| CTRF | https://ctrf.io | Test and check results file; SFF-RFC-0006 builds on it | MIT |
| GitHub issue forms | https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests/syntax-for-issue-forms | Done-when and depends-on fields; SFF-RFC-0003 topic | n/a |
| MADR 4.0 | https://adr.github.io/madr/ | Decision record front matter; SFF-RFC-0005 is a superset | MIT / CC0 |
| W3C Design Tokens (DTCG) | https://www.designtokens.org/tr/drafts/format/ | Token file format; named in SFF-RFC-0004 | W3C |
| axe-core | https://github.com/dequelabs/axe-core | Accessibility check in Playwright | MPL-2.0 |
| OpenSSF Scorecard | https://github.com/ossf/scorecard | Scores 0 to 10 per check, used for self-scored coverage (SFF-RFC-0002) | Apache-2.0 |

## Options

1. **Write the mature format under each RFC now, map to SFF names later (recommended):** small changes, useful today, and the formats will not move much. A mapping note in `docs/standards.md` keeps the link to each RFC.
2. **Write the SFF draft fields directly:** closest to the foundation, but the drafts will change and few tools read them.
3. **Do nothing:** the factory works, but its evidence stays in prose and our own shapes.

## Recommendation

Option 1, in two phases.

**Phase E, standard formats (#484):** verify findings as SARIF-compatible data shown in the Wizard; issue forms with done-when criteria, and Classify asks for them; check results as CTRF; `factory manifest`; decision records with MADR front matter and a check.

**Phase F, learn and tidy (#485):** autonomy advice from the numbers; review-by dates on context and feature maps; an accessibility check step; tokens in DTCG; a deploy record per deploy.

Left out on purpose: OpenLineage export (OCEL 2.0 already serves research), signed manifests, cross-agent tool calls with signed audit chains, and a public benchmark.

## Zones and autonomy

Docs (level 3), tooling (2), wizard (2), governance (1, for `factory/`, `skills/`, `.github/`) and the brand files. Nothing widens an agent's access.

## Decisions (Lau, 2026-12-11)

- [x] Use the mature formats now, map to SFF names later.
- [x] The manifest lists self-scored SFF coverage, so this comparison can be re-run.
- [x] No outside engagement with the foundation for now.
- [x] The accessibility check targets adopters' pages and can also run on the Wizard.
- [x] No benchmark for now.
