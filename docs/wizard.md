# Factory Wizard

Factory Wizard is a desktop app for running coding agents on a repository under the factory's rules. You watch the agent work and answer what the autonomy map does not allow. You review its proposal and diff next to the factory checks, and you open a draft pull request. It is a cockpit, not an editor, so keep your usual editor for writing code by hand.

Factory Wizard was called Factory Desk until December 2026. The design decisions are:

- [specs/desk/proposal.md](../specs/desk/proposal.md), the original local app
- [decision 0002](../factory/decisions/0002-desk-zone.md), the zone
- [decision 0003](../factory/decisions/0003-factory-wizard.md), the Electron + Lit desktop app and the rename

Projects, a lead agent and sub-agent threads are planned in issue #53.

## Start it

You need:

- Node 22+ and git
- for Claude Code, a signed-in Claude account or `ANTHROPIC_API_KEY`
- the GitHub CLI (`gh`), only to open pull requests

```bash
npm install
npm run wizard -- --repo /path/to/your/repo
```

The Wizard builds its UI and opens its own window. Nothing listens on a network port. The window talks to the agent process over Electron IPC, through a preload bridge that only sends and receives Wizard events. The page itself is sandboxed and has no Node access.

On npm 11 and later, `allowScripts` in `package.json` approves the install scripts of Electron and esbuild, so that `npm install` downloads the Electron binary.

## How a thread runs

1. **Sessions:** describe the change or paste an issue, then press Start agent. The Wizard does two things, so the agent never touches your checkout or `main`:
   - it creates a branch `wizard/<words>-<id>`
   - it creates a git worktree under `.factory/worktrees/`
2. **Agent:** the transcript shows the agent's messages, plan and tool calls. When the agent asks for permission, the zone gate answers from `factory/autonomy.yaml`:

   | Tool kind | Allowed from level |
   | --- | --- |
   | read, search, think | 1 |
   | edit, delete, move | 2 |
   | execute, fetch | 3 |
   | anything else | always asks |

   The strictest zone among the touched files wins. Some requests always ask you:
   - paths outside the worktree
   - edits without a path
   - connector tools listed as irreversible

   Tools on a connector's deny list are refused. Each automatic answer shows its reason.
3. **Proposal:** when the agent writes `specs/<change>/proposal.md`, approve or reject it, with an optional note. The Wizard records your decision in the file. It then tells the agent to continue to station 3, or to revise.
4. **Diff and checks:** this view shows:
   - every changed file, with its zone and level
   - a side-by-side diff
   - the result of `factory check all`, which runs after every agent turn

   Open draft PR is enabled once every file is committed and every check passes. Merging stays with people on GitHub.
5. **Terminal:** the commands the agent ran and their output.

**Autonomy map** and **Integrations** show the current zones and connector modules, read-only.

## Settings

`factory/wizard.yaml` sets:

- the agents you can use, and the default: any [Agent Client Protocol](https://agentclientprotocol.com) agent, pinned to a version. See [Choose an agent](agents.md) for Claude, Codex, Gemini and local models
- the worktree folder
- the branch prefix
- the event log

## Event log

`event_log` in `factory/wizard.yaml` has three modes:

| Mode | What it does |
| --- | --- |
| `off` | Writes nothing |
| `local` (default) | Writes every event to `.factory/wizard/<session>.jsonl` for your own review |
| `research` | Same, plus your participant code, after you say yes on first start |

Each line follows `factory/events.schema.json`. It says what happened and who decided: `human`, `agent`, `gate` (the autonomy map), `config` (`factory/permissions.json`) or `wizard`. Gate decisions also carry the rule, zone and level.

The folder is git-ignored and nothing is sent anywhere. To take part in a study, see [Research use](research.md).

## Not yet

- A shell for people inside the Wizard, because it would bypass the zone gate
- Editing the autonomy map or adding connectors from the UI
- A packaged installer (#61)
