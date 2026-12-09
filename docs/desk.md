# Factory Desk

Factory Desk is a local, IDE-style app for running coding agents on a repository under the factory's rules. You watch the agent work, answer what the autonomy map does not allow, review its proposal and diff next to the factory checks, and open a draft pull request. It is a cockpit, not an editor: keep your usual editor for writing code by hand.

The design decision is in [specs/desk/proposal.md](../specs/desk/proposal.md) and [decision 0002](../factory/decisions/0002-desk-zone.md).

## Start it

Requires Node 22+, git, and for Claude Code a signed-in Claude account or `ANTHROPIC_API_KEY`. The GitHub CLI (`gh`) is needed only to open pull requests.

```bash
npm install
npm run desk -- --repo /path/to/your/repo
```

The Desk builds its UI, starts on `127.0.0.1:4545` and prints a one-time login link. Open that link; other local programs and websites cannot use the Desk without it.

## How a session runs

1. **Sessions:** describe the change or paste an issue, then press Start agent. The Desk creates a branch `desk/<words>-<id>` and a git worktree under `.factory/worktrees/`, so the agent never touches your checkout or `main`.
2. **Agent:** the transcript shows the agent's messages, plan and tool calls. When the agent asks for permission, the zone gate answers from `factory/autonomy.yaml`:

   | Tool kind | Allowed from level |
   | --- | --- |
   | read, search, think | 1 |
   | edit, delete, move | 2 |
   | execute, fetch | 3 |
   | anything else | always asks |

   The strictest zone among the touched files wins. Paths outside the worktree, edits without a path, and connector tools listed as irreversible always ask you; tools on a connector's deny list are refused. Each automatic answer shows its reason.
3. **Proposal:** when the agent writes `specs/<change>/proposal.md`, approve or reject it with an optional note. The Desk records your decision in the file and tells the agent to continue (station 3) or revise.
4. **Diff and checks:** every changed file with its zone and level, a side-by-side diff, and the result of `factory check all`, which runs after every agent turn. Open draft PR is enabled once every file is committed and every check passes. Merging stays with people on GitHub.
5. **Terminal:** the commands the agent ran and their output.

**Autonomy map** and **Integrations** show the current zones and connector modules, read-only.

## Settings

`factory/desk.yaml` sets the agent command (any [Agent Client Protocol](https://agentclientprotocol.com) agent, pinned to a version), the worktree folder, the branch prefix and the event log.

## Event log

With `event_log: true` the Desk writes every prompt, tool call, permission decision, proposal decision, stop and check result to `.factory/desk/<session>.jsonl`. The folder is git-ignored and nothing is sent anywhere. For a study, these logs show how decisions were split between people, agents and the zone gate; ask participants before you collect them.

## Not in v1

- A shell for people inside the Desk (it would bypass the zone gate)
- Editing the autonomy map or adding connectors from the UI
- Dragging and resizing windows, and a packaged desktop app
