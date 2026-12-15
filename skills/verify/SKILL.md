---
name: verify
description: Independently check that a change does what its proposal says, using evidence from the real artifact. Use at the Verify station or before calling any task done.
metadata:
  owner: "@lauPhilip"
  version: "2"
  status: active
  review_by: "2027-06-11"
---

# Verify

Verification means proving a change works by checking the real thing, not by trusting the author. This skill follows Lauren Tan's approach in [pstack](https://github.com/cursor/plugins/tree/main/pstack) (MIT): deterministic checks first, agent judgement last, and evidence for every claim.

## Steps

1. Read the approved proposal linked from the pull request. If there is none, the verdict is "not verifiable" and you stop.
2. Run the deterministic layers and record their output:
    1. `npm run lint` and `npx tsc -p tsconfig.json --noEmit`
    2. `npm test`
    3. `npm run factory -- check all origin/main..HEAD`
3. Exercise the change the way a user would: run the CLI command, open the page, call the endpoint. Capture the output.
4. Compare what you observed with each point of the proposal.
   If the prompt lists domain examples, report each one on its own line: `Example: <topic>/<case>: met|not met|not touched <evidence>`.
   A `never` example that the change makes possible is a blocker finding.
5. If the prompt lists new or changed functions, hunt for duplicates. Search the repo for code that already does the same thing, by what it does and not only by name. Use at most 10 searches. Read both pieces and their callers. Similar is not the same.
   For each real duplicate, decide: reuse the old one, merge the two, or keep both for a clear reason.
6. List each problem on its own line. The Wizard shows it next to the code and saves it as SARIF:
   `Finding: <info|minor|major|blocker> <bug|security|performance|test|docs|style|duplicate|other> <file>[:<line>] <what is wrong> [Fix: <suggested fix>]`
   A duplicate reads `<name> repeats <other file>:<other name>. Decision: <reuse|merge|keep>. Evidence: <why>`. Reuse or merge is major; keep is info.
7. Give proof for each criterion the prompt lists (C1, C2 and so on), one line each:
   - `Proof: C1 test <test file>`: a test that shows the criterion. The Wizard checks it fails on the base commit and passes now.
   - `Proof: C2 run <command>`: a command you ran yourself, exactly as you ran it. The Wizard checks it ran and ended well.
   - `Proof: C3 shot <file>`: a screenshot or other file you saved in this worktree.
   - `Proof: C4 gap <why>`: say so when you found no way to prove it. A named gap is better than weak proof.
8. Write the verdict: **verified**, **not verified** or **not verifiable**, followed by one line per proposal point with its evidence. End with the line `Verdict: <verdict>`.

## Rules

- A self-report, "it compiles" or a cached result is not evidence. Re-run it.
- Name only commands you ran and files you saved. The Wizard checks every proof line, and one it cannot match becomes a gap.
- When a check fails, suspect your observation first: re-run it before reporting.
- If the same problem shows up in several pull requests, recommend turning it into a check in `src/checks/` instead of another rule in prose.
