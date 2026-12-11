# Proposal: Intent and limits, prove and remember (phases I and J)

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-11
- **Status:** approved (all 11 gaps); defaults below are open for review in this PR

## Problem

The "AI-native Software Factory" slide deck (about 170 slides, Danish) covers 50 themes and 23 extra perspectives. The template already covers or plans most of them. Eleven are missing:

1. Agents start on any ready issue. No written company intent says what the factory is for, and no step can kill a weak idea before agents spend hours on it (#06c, #01b, #08d).
2. Cost per thread is measured but never capped. A thread, or a night shift, can run as long as it likes (#25c).
3. There is a Stop button per thread, but no way to stop everything at once (#43, #22b).
4. Domain experts have a role but nowhere to write the rules, examples and exceptions that agents must respect (#62, #64 to #66).
5. Nothing shows whether a new model, agent or skill made the factory better on the company's own code (K4, #39).
6. Skills, agent profiles and rules have no owner, status or review date, so they go stale (#23b, #41, K7).
7. "Waiting for a person" is one number; it is not split by kind of decision (appendix I, #51).
8. Nothing warns when one thread can read private data, read untrusted content and write outward (the "lethal trio", K8).
9. Only Verify can use its own agent profile; other stations always use the default (#25b).
10. No check for dependency and layer rules (#12).
11. The adoption guide has no baseline, no decision points with exit criteria and nothing on people or law (appendix L).

Comparison: https://claude.ai/artifact/7thMcYLME1tNEBZTJWWcUR. Tracking issues #561 (phase I) and #562 (phase J). Like phases A to H, all of it runs inside Factory Wizard or the CLI, not paid cloud CI.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| Matt Pocock's "grill-me" skill | https://github.com/mattpocock/skills/tree/main/skills/productivity/grill-me | One question at a time until the idea is sharp | MIT |
| Simon Willison, "the lethal trifecta" | https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/ | The three-way test for prompt injection risk | n/a (pattern) |
| dependency-cruiser, NetArchTest, ArchUnit | https://github.com/sverweij/dependency-cruiser, https://github.com/BenMorris/NetArchTest, https://www.archunit.org | Ready-made layer and dependency checks per language | MIT, MIT, Apache-2.0 |
| SWE-bench style replay | https://www.swebench.com | Give an agent the code before a real change and its issue; score with the real tests | MIT |
| AWS AI-DLC, intent first | https://aws.amazon.com/blogs/devops/ai-driven-development-life-cycle/ | Short intent instead of a requirements document | n/a (pattern) |
| Our own modules | `wizard/server/classify.ts`, `capacity.ts`, `night.ts`, `numbers.ts`, `src/metrics/`, `src/checks/` | Lead tools, queue, night shift, metrics, check framework | Apache-2.0 |

## Options

1. **Build all 11 in the Wizard, the CLI and plain files (recommended):** small modules next to the existing ones, the same event log, no new service.
2. **Only the files and docs (intent, domain, cards, adoption guide), no Wizard changes:** cheap, but nothing enforces the budget, the stop switch or the grill step.
3. **Do nothing:** the factory keeps working on ideas nobody checked against a goal, with no cost cap or stop switch, which gets riskier as the night shift is used.

## Recommendation

Option 1, one PR per sub-issue, each with unit tests and a feature test.

**Phase I, intent and limits**

1. **Intent file (#564).** `factory/intent.yaml` with `goals` (each names the metric it should move), `bets`, `principles`, `non_goals` and `risk_appetite`, a JSON schema and `factory check intent`. It sits in the governance zone.
2. **Grill skill (#565).** `skills/grill` asks, one at a time: which bet does this serve, what do we say no to, which non-goal is close, what is the cheapest test, how do we know in 90 days. Verdict: go, reshape or kill. The proposal template gets "Fit with intent" and "Kill criteria".
3. **Grill in the Wizard (#566).** A `grill_issue` lead tool and a Grill button. The Wizard logs `intent.grilled` with the verdict. Kill adds the `killed` label with the reason and closes the issue as not planned.
4. **Budget per thread (#567).** `budget.thread_minutes` (default 60) and optional `budget.thread_tokens` in `factory/wizard.yaml`. At the cap the Wizard pauses the thread, logs `budget.hit` and asks a person: add time or stop.
5. **Daily budget (#568).** Optional `budget.day_minutes` per install. When used up, no new thread or night-shift issue starts that day.
6. **Stop switch (#569).** A Stop all button stops every turn, pauses the queue and the night shift and logs `factory.stopped`. A `factory/STOP` file in the repo does the same for every Wizard on start and before each new thread, and the gh-aw workflows skip when it exists. Removing the file, or Resume, undoes it.
7. **Decision latency (#570).** Split waiting time by kind: Classify answer, proposal approval, permission, review, merge, deploy. Count handoffs per change. In `factory metrics` and the Numbers tab.
8. **Agent per station (#571).** `stations:` maps classify, propose, implement and verify to agent profiles. `verify_agent` keeps working.
9. **Docs (#572).**

**Phase J, prove and remember**

10. **Domain folder (#573).** `domain/<topic>/` with `rules.md` and `examples.md` (a table: case, input, expected, kind = good, exception or never). A `domain` zone at level 1 owned by the domain expert. `factory check domain` checks the table format.
11. **Domain examples in Propose and Verify (#574).** Propose cites the matching examples; Verify reports each as met or not met.
12. **Replay (#575, #576).** `factory replay [--count 10] [--agent <profile>]` picks merged PRs with tests, checks out the parent commit in a worktree, gives the agent the linked issue, then runs the PR's own tests and scores pass rate, diff size against the real change, minutes and tokens. Results in `.factory/replay/<run>.json` and the Numbers tab. A decision record that changes the default agent or model links a run. Named replay because `npm run bench` already times speed.
13. **Cards (#577).** Frontmatter `owner`, `version`, `status` (pilot, in-use, retiring) and `review_by` on skills, rules and agent profiles, plus `evals/` per skill. `factory check cards` fails on a missing owner or a past date.
14. **Lethal trio warning (#578).** Two new connector tool tags, `private_data` and `untrusted_input`. If a thread's tools cover both plus a write or irreversible tool, the Wizard warns before start; allowing it needs a decision record.
15. **Architecture check (#579).** `rules/architecture.md` plus example check entries per language, with an eShopOnWeb layer rule.
16. **Baseline (#580).** `factory metrics --before <date>` uses PRs merged before the factory started.
17. **Adoption guide (#581).** Exit criteria per decision point, a decision-rights sheet, a page for business people, and a checklist for works council, job-satisfaction baseline, GDPR, NIS2 and AI Act article 4 (not legal advice).

Order: phase I first (the budget and stop switch make the night shift safer), then phase J.

## Zones and autonomy

Touches `src/` and `test/` (tooling, level 2), `wizard/` (level 2), `factory/`, `skills/`, `rules/` (governance, level 1, human review) and `docs/`. Adds a `domain` zone at level 1. No new access for agents: budgets, the stop switch and the trio warning only take freedom away.

## Defaults, open for review

- [ ] The factory owner writes `factory/intent.yaml`; a business lead approves it.
- [ ] Kill labels the issue `killed` and closes it as not planned.
- [ ] Budget: 60 agent minutes per thread, no token cap, no daily cap unless set.
- [ ] Stop switch: both the button and the `factory/STOP` file.
- [ ] Replay: 10 changes, run by hand, cited when the default agent or model changes.
