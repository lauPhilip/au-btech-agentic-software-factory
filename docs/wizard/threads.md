# Threads

The right column: every thread, and the open thread with its work. A thread is one task in its own branch and git worktree. Back to the [feature map](feature-map.md).

![A permission card, a blocked thread, then Diff and checks, Terminal and Proposal](img/thread-tabs.png)

From left to right: a thread waiting for you on the Agent tab, a blocked thread, then Diff and checks, Terminal and Proposal.

## Thread list (T1)

Code: `wizard/ui/threads.ts`, `wizard/server/states.ts`

Each row shows the title (the first line of the task), its state, a LOCAL badge if it runs on a local model, and **? n** for requests waiting for you. A blocked thread also says why in one line (T10). Click a row to open it, or click **Waiting for you** in the header to open the first thread that needs you. To close the open thread again, click **_** (Minimize thread) next to its title, or click its row once more (T13). The list and the normal column widths come back. Stopped threads are hidden unless open. With no threads, the list says to ask the lead.

| State | Means |
| --- | --- |
| queued | Created, the agent is starting |
| working | The agent is on a turn |
| waiting for you | A request needs your answer |
| idle | The turn ended; send a follow-up or review |
| blocked | Checks failed or an error happened |
| review ready | A draft PR is open |
| done | You or the lead marked it done; it is closed to keep its context small |
| stopped | The agent process ended |

Done and stopped are final.

## Where threads come from (T2)

Code: `start` in `wizard/server/sessions.ts`, `wizard/server/tools.ts`

Only the lead starts threads, with its `start_thread` tool (see [Lead chat](lead.md)). There is no New thread bar, so every thread goes through the project's agent, model, connectors, approval setting and `max_parallel`. The Wizard makes a branch `wizard/<words>-<id>` and a worktree under `.factory/worktrees/`, starts the agent there and sends the task.

## Agent tab (T3, T4, T5, T10)

Code: `wizard/ui/threads.ts`, `wizard/ui/items.ts`, `wizard/server/gate.ts`, `wizard/server/runner.ts`

| Part | What it does |
| --- | --- |
| Title line | Task, agent and state. |
| Blocked line | For a blocked thread, why in one plain line, such as "Checks could not run: the repo needs npm ci once." or which checks fail. |
| Plan | The agent's plan, if it sends one: … pending, ▶ in progress, ✓ done, ✗ failed. |
| Transcript | The task, folded step groups and replies, as in the [lead chat](lead.md). |
| Needs your OK | A request the rules did not answer, in plain words: what the agent wants ("The agent wants to run a command"), why it needs you ("The tooling zone is manual. Agents there ask before they…"), the rule behind it, and the agent's options plus Stop turn. "Always allow" is never offered, so the gate sees every later call. |
| Rule answered | A request the rules answered for you, with the reason. |
| Follow up and Send | Another message to the agent. Off while it works or waits. |
| Stop | Cancels the current turn. |
| Done | Marks the thread done and closes it. |

The zone gate answers each request from `factory/autonomy.yaml` and `factory/permissions.json`. The strictest zone wins.

| Tool kind | manual zone | auto zone |
| --- | --- | --- |
| read, search, think | on its own | on its own |
| edit, delete, move, execute | asks | on its own, unless sensitive |
| fetch, anything else | asks | asks |

Sensitive calls ask you even in an auto zone: paths outside the worktree, edits with no path, and commands on `sensitive_commands`. Irreversible connector tools always ask. Denied connector tools are refused. Zones marked `local_only` refuse agents that are not on a local model.

If the agent goes quiet, the transcript shows how long once a minute. With a timeout under two minutes, it shows it at half the timeout. After `agent_timeout_minutes` (decimals work, such as 0.5) the Wizard cancels the turn and says why.

## Proposal tab (T6)

Code: `proposal` in `wizard/ui/factory.ts`, `decideProposal` in `wizard/server/factory.ts`

Shows the first `specs/<change>/proposal.md` the thread changed, with its status. Add an optional note and press Approve or Reject. The Wizard writes the status into the file's `- **Status:**` line and tells the agent: go on with the spec and plan, or revise or stop. Both buttons are off while the agent works. With no proposal yet, the tab says the agent writes one before it builds.

## Terminal tab (T7)

Code: `wizard/ui/terminal.ts`

A read-only replay of the commands the agent ran, with their output and result. You cannot type here: a shell for people would skip the gate.

## Diff and checks tab (T8, T9)

Code: `wizard/ui/review.ts`, `wizard/ui/diff.ts`, `wizard/server/review.ts`

| Part | What it does |
| --- | --- |
| Changed files | A, M or D, the path, its zone and mode, and "uncommitted" if the agent has not committed it. Click a file to diff it. |
| Checks | The checks from `factory/wizard.yaml`, run in the worktree after every agent turn, all at the same time, so a run takes as long as the slowest check: ✓ or ✗ per check with details. Lint and type check keep a cache in `.factory/cache/`. If the checks cannot start, a plain reason, with the raw output behind Show details. |
| Diff | Side-by-side Monaco diff against the thread's base commit. Loaded only when the tab first opens. |
| Refresh | Reads the changes again. |
| Run checks | Runs the checks now. |
| Hint | What stops a PR: uncommitted files or failing checks. A link once the PR is open. |
| Open draft PR | Runs `gh pr create --draft` for the branch. Works once every file is committed and every check passes. Merging stays on GitHub. |

## Tests

- Unit: `test/ui.test.ts` (plain approval cards; blocked reason), `test/wizard.test.ts` (UI folds thread states; quiet agent), `test/checks.test.ts` (sessions in a worktree; zone gate; UI state for transcript, review and checks; check output; proposal decisions)
- Unit: `test/ui.test.ts` (an open thread can be closed again)
- Feature: `test/feature/approvals.feature.test.ts` (no New thread bar; no Always allow), `test/feature/threads.feature.test.ts` (blocked thread says why), `test/feature/window.feature.test.ts` (Minimize closes the thread, a click on its row too)
- No feature test yet for follow-ups, Stop and Done, Proposal, Terminal, Diff and checks or Open draft PR. PR #219 adds most of them (#182, #185).
