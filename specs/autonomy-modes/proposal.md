# Proposal: two autonomy modes, manual and auto

Tracking issue: #651. Asked by Lau on 2026-12-12. Done on 2026-12-12.

## What changes

The 0 to 5 autonomy levels become two modes per zone:

- **manual**: a person approves each change.
- **auto**: the agent goes ahead, but still asks on sensitive things.

Six levels are hard to explain, and the Wizard only used three cut points (read at 1, edit at 2, run commands at 3). Two modes match how people talk: "ask me" or "go ahead".

## How it works

| | manual | auto |
| --- | --- | --- |
| Read and search files | on its own | on its own |
| Edit, delete, move files | asks | on its own |
| Run commands that name files | asks | on its own, unless sensitive |
| Anything sensitive (below) | asks | asks |

Always sensitive, in both modes:

1. Any file in a manual zone. The strictest zone a change touches wins.
2. Irreversible connector tools.
3. Paths outside the thread's worktree, or an edit or command that names no file.
4. Fetching from the network.
5. Commands on the `sensitive_commands` list in `factory/autonomy.yaml`, for example `git push`, `npm publish`, `rm -rf`, `curl`.

`closed: true` (was level 0) means agents never see or touch a zone's files, like `secrets`. Closed is a guard, not a third mode.

## Starting modes

| Zone | Was | Now | Why |
| --- | --- | --- | --- |
| docs | 3 | auto | 20+ agent PRs, 100% approval, no revert |
| tooling | 2 | auto | same evidence |
| wizard | 2 | auto | same evidence |
| governance | 1 | manual | it holds the rules; a mistake widens access everywhere |
| domain | 1 | manual | needs a domain expert |
| integrations | 1 | manual | 9 of 20 agent PRs so far |
| secrets | 0 | closed | never |
| default | 1 | manual | unknown files ask |

## Where it shows

- `factory/autonomy.yaml`: `mode` per zone, `default_mode`, `closed`, `sensitive_commands`. No support for the old `level`, since there is no release yet. The check says how to convert: 0 closed, 1 and 2 manual, 3 and up auto.
- Wizard gate, Rules page, approval cards and Diff badge.
- Night shift picks only issues whose zones are all auto.
- Deliver rolls back on its own only when every touched zone is auto.
- Autonomy advice says "may switch to auto" or "should go back to manual", with the same evidence rule as before.
- Git history records mode changes, and reads old level changes as modes.
- Decision record ADR-0005 supersedes ADR-0001.
