# Proposal: proof for each change

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-15
- **Status:** approved

Tracking issue: #866. Full proposal with the landscape: https://claude.ai/artifact/9KESeMRLTgBrkWEzB3YJ2e

## Problem

A thread can open a draft PR with green checks and no proof that the behaviour works. Verify is a button a person may never press. The issue's "Done when" list stops at Classify and never reaches Verify. Verify writes its evidence as free text, and nothing checks it. Nothing shows that a new test fails without the change.

## Existing work to reuse

| Project, standard or pattern | Link | What we reuse | Licence |
| --- | --- | --- | --- |
| SWE-bench FAIL_TO_PASS | https://openai.com/index/introducing-swe-bench-verified/ | A test counts as proof only if it fails before and passes after | MIT |
| SWT-Bench | https://arxiv.org/html/2406.12952v2 | A bug fix starts with a test that reproduces the bug | MIT |
| Showboat | https://simonwillison.net/2026/Feb/10/showboat-and-rodney | Proof is a command with its real output, recorded by the tool, not typed by the agent | Apache-2.0 |
| Cursor agent factory, Devin | https://arize.com/blog/inside-cursors-agent-factory-how-it-verifies-ai-written-code/ | Proof on the PR, and a list of what was not tested | n/a |
| Stryker incremental | https://stryker-mutator.io/docs/stryker-js/incremental/ | Mutation testing on changed code only, opt-in | Apache-2.0 |
| mutation-testing-elements report schema | https://github.com/stryker-mutator/mutation-testing-elements | One report format for Stryker JS, Stryker.NET and others | Apache-2.0 |

## Domain examples

None. This changes the factory itself, not a business domain.

## Options

1. **Proof chain in the Wizard (chosen):** criteria, red then green, Proof lines, a checker, a proof record and a PR gate. Small modules, all local.
2. **Ask Verify to try harder:** only change the skill text. Cheap, but proof stays the agent's word.
3. **Do nothing:** green checks keep standing in for proof.

## Recommendation

Option 1, as phase M in nine PRs (see `tasks.md`).

1. **Criteria.** Each thread gets C1, C2 and so on. They come from the issue's "Done when", the proposal's "Done when" and the domain examples that apply. With none of these, the prompt's first line is C1. The list is fixed when Verify first starts.
2. **Red then green.** The Wizard copies the change's new and changed test files onto the base commit. It runs them there with the `related` check command, one file at a time. A test that fails on base and passes on HEAD is red then green. A test that passes on both is always green. In a legacy zone that is a test that pins old behaviour. A test whose imports are missing on base is red, weak.
3. **Proof lines.** Verify ends with one line per criterion: `Proof: C1 test <file>`, `Proof: C2 run <command>`, `Proof: C3 shot <file>` or `Proof: C4 gap <why>`.
4. **Checker.** The Wizard checks each line. A test must be red then green, or pin old behaviour in a legacy zone. A run must be a command the verifier ran that ended well. The Wizard runs it again when the gate would allow it in an auto zone, and marks it "seen, not replayed" when not. A shot must exist. A failed check or a missing line is a gap.
5. **Proof record and gate.** `.factory/results/<commit>-proof.json` holds each criterion, its status and its evidence with file hashes. Status is proven, gaps or not proven. No current proven or gaps record means no draft PR, unless a person overrides with a reason. Gaps add the `done-with-gaps` label in manual runs. Auto runs call `proofHold` and stop before the PR.
6. **Proof on the PR and in the Wizard.** The PR body gets a Proof table and a Gaps list. The acceptance record gets the proof summary. Diff and checks shows one row per criterion.
7. **Storyboard.** For UI changes, the verifier writes a short storyboard: open, click, type, expect. The Wizard plays it in its hidden window and saves a shot after each step. A missing expected text fails it.
8. **Mutation testing, opt-in.** `mutation:` in `factory/wizard.yaml` runs the adopter's own mutation command on changed files. A score under `min_score` is a minor finding, never a block.
9. **Docs.**

Bug issues need at least one red then green test, or the record gets a gap. Verify starts by itself once full checks pass in a thread whose zones are all auto.

## Zones and autonomy

Touches `wizard/`, `factory/` config, schema and decisions, `skills/verify`, `test/` and `docs/`. No new access for agents. The Wizard, not the agent, runs the red then green runs and the replays. Replays go through the same gate rules as the agent's own calls.

## Open questions

All answered by Lau on 2026-12-15, with the recommended answers.

- [x] No verdict: refuse the PR, with a logged person override
- [x] Verify starts by itself in auto zones and auto runs; a button in manual zones
- [x] Screenshots stay on the PC; the PR shows text proof and hashes
- [x] Replay only what the gate would allow in an auto zone
- [x] A bug fix needs a red test
- [x] Mutation testing is off by default
