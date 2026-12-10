# Threads

The right column: every thread, and the open thread with its work. A thread is one task in its own branch and git worktree. Back to the [feature map](feature-map.md).

![The Agent tab with a permission card, then Diff and checks, Terminal and Proposal](img/thread-tabs.png)

From left to right: a thread waiting for you on the Agent tab, then Diff and checks, Terminal and Proposal.

## Thread list (T1)

Code: `wizard/ui/threads.ts`, `wizard/server/states.ts`

Each row shows the title (the first line of the task), its state, a LOCAL badge if it runs on a local model, and **? n** for requests waiting for you. Click a row to open it. Stopped threads are hidden unless open.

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

## Start a thread by hand (T2)

Code: `wizard/ui/threads.ts`, `start` in `wizard/server/sessions.ts`

Type one task in **New thread** and press Start or Enter. The Wizard makes a branch `wizard/<words>-<id>` and a worktree under `.factory/worktrees/`, starts the agent there and sends the task.

A thread started by hand uses the Wizard's default agent. It does not use the project's agent, model, connectors, approval setting or `max_parallel`. Threads from the lead do.

## Agent tab (T3, T4, T5)

Code: `wizard/ui/threads.ts`, `wizard/ui/items.ts`, `wizard/server/gate.ts`, `wizard/server/runner.ts`

| Part | What it does |
| --- | --- |
| Title line | Task, agent and state. |
| Plan | The agent's plan, if it sends one: … pending, ▶ in progress, ✓ done, ✗ failed. |
| Transcript | The task, folded step groups and replies, as in the [lead chat](lead.md). |
| Needs your OK | A request the rules did not answer: what the agent wants, the reason (for example "execute needs level 3, zone is at 2"), and the agent's options plus Cancel. "Always allow" is never offered, so the gate sees every later call. |
| Rule answered | A request the rules answered for you, with the reason. |
| Follow up and Send | Another message to the agent. Off while it works or waits. |
| Stop | Cancels the current turn. |
| Done | Marks the thread done and closes it. |

The zone gate answers each request from `factory/autonomy.yaml` and `factory/permissions.json`. The strictest zone wins.

| Tool kind | Allowed from level |
| --- | --- |
| read, search, think | 1 |
| edit, delete, move | 2 |
| execute, fetch | 3 |
| anything else | always asks |

Paths outside the worktree and edits with no path ask you. Irreversible connector tools always ask. Denied connector tools are refused. Zones marked `local_only` refuse agents that are not on a local model.

If the agent goes quiet, the transcript shows how long, once a minute. After `agent_timeout_minutes` the Wizard cancels the turn and says why.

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
| Changed files | A, M or D, the path, its zone and level, and "uncommitted" if the agent has not committed it. Click a file to diff it. |
| Checks | `factory check all`, run in the worktree after every agent turn: ✓ or ✗ per check with details. If the checks cannot start, the last lines of their output. |
| Diff | Side-by-side Monaco diff against the thread's base commit. Loaded only when the tab first opens. |
| Refresh | Reads the changes again. |
| Run checks | Runs the checks now. |
| Hint | What stops a PR: uncommitted files or failing checks. A link once the PR is open. |
| Open draft PR | Runs `gh pr create --draft` for the branch. Works once every file is committed and every check passes. Merging stays on GitHub. |

## Tests

- Unit: `test/wizard.test.ts` (UI folds thread states; quiet agent), `test/checks.test.ts` (sessions in a worktree; zone gate; UI state for transcript, review and checks; check output; proposal decisions)
- Feature: `test/feature/approvals.feature.test.ts` (no Always allow)
- No feature test yet for the thread list, follow-ups, Stop and Done, Proposal, Terminal, Diff and checks or Open draft PR. PR #219 adds most of them (#182, #185).
