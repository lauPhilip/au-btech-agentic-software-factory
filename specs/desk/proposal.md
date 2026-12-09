# Proposal: Factory Desk, a local IDE for running factory agents

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-09
- **Status:** approved

## Problem

The factory has rules, an autonomy map, stations and connectors, but people only see them as YAML files and CLI output. There is no place to watch an agent work on a repo, stop it, answer its questions, and review its proposal and diff against the factory's own gates. Issue #27.

Factory Desk is a local, IDE-style app for that. It is a cockpit for the factory, not a new editor: people keep VS Code or JetBrains for writing code by hand.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| Agent Client Protocol (ACP), `@agentclientprotocol/sdk` | https://zed.dev/acp | Open editor-to-agent protocol: sessions, streamed updates, tool calls, permission requests | Apache-2.0 |
| Claude Code ACP adapter, `@zed-industries/claude-code-acp` | https://zed.dev/blog/claude-code-via-acp | Runs Claude Code behind ACP | Apache-2.0 |
| Claude Agent SDK | https://platform.claude.com/docs/en/agent-sdk/typescript | Fallback runner with `canUseTool` permission hooks | Anthropic commercial terms |
| Monaco editor | https://github.com/microsoft/monaco-editor | Diff viewer | MIT |
| xterm.js and node-pty | https://github.com/xtermjs/xterm.js | Terminal pane | MIT |
| claudecodeui, opcode | https://github.com/siteboon/claudecodeui | Layout ideas only, not code | AGPL-3.0 |
| Tauri 2 | https://v2.tauri.app | Optional desktop wrapper after v1 | MIT / Apache-2.0 |

Our own parts: `src/checks/`, `readAutonomy()`, `integrations/*/connector.yaml` and `brand/tokens/_tokens.scss`.

## Options

1. **Local web app on ACP:** `npm run desk` starts a localhost server and opens the browser. Works with any ACP agent, stays TypeScript, SCSS and Apache-2.0. About 8 PRs.
2. **Desktop app (Tauri or Electron):** the same UI as an installable app. Adds Rust or a large runtime, plus signing and installers per OS.
3. **Fork an existing agent GUI:** fast start, but Claude Code only, and AGPL clashes with the template's licence.
4. **Do nothing:** agents run in a terminal and the autonomy map stays invisible while they work.

## Recommendation

Option 1, approved by @lauPhilip on 2026-12-09. Parts:

1. **Desk server** (Node 22): binds to `127.0.0.1`, checks a per-run token on every request and WebSocket.
2. **Agent runner:** starts an ACP agent as a child process, `claude-code-acp` by default, set in `factory/desk.yaml`. Each session works in its own git worktree on a branch.
3. **Zone gate:** matches each ACP permission request to a zone in `factory/autonomy.yaml`, answers it within the zone's level, and asks the human otherwise. Connector tools marked `irreversible` always ask.
4. **Check runner:** runs the `factory check` functions on the worktree after each agent turn.
5. **UI** (Vite, React, SCSS with the v3 tokens): Sessions, Agent, Terminal, Diff, Proposal review, Autonomy map and Integrations windows.
6. **Event log:** prompts, tool calls, decisions, stops and check results in `.factory/desk/<session>.jsonl`, git-ignored, never sent anywhere.

## Zones and autonomy

Adds a `desk` zone (`desk/**`) at level 2 with gates `ci` and `human-review`, like `tooling`. Editing `factory/autonomy.yaml` is in the governance zone at level 1, so this change carries decision record 0002. The Desk never pushes to `main`, never merges, and only opens draft pull requests.

## Open questions

- [x] Build option 1 (approved 2026-12-09)
- [ ] Name "Factory Desk" in `desk/`, assumed until Lau says otherwise
- [ ] React for the UI, assumed for the Monaco and xterm.js wrappers
- [ ] Event log on by default, or only for study participants who opt in
- [ ] Test Codex or Copilot through ACP before release, or Claude Code only in v1
