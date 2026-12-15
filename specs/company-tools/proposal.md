# Proposal: company tools and tool jobs

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-15
- **Status:** approved

Tracking issue: #947. Full proposal with a mock of the page: https://claude.ai/artifact/HSXFrj7NNfTD75WPr2cRQK

## Problem

Agents already call tools: files, commands and connectors over MCP. Two things are missing.

1. A company that wants its own tool must write an MCP server. Most in-house tools are already scripts: a PowerShell report, a Python export, a SQL runner.
2. Every tool call needs an agent. A simple job, such as "check stock every hour", costs a model run and tokens, and is harder to trust.

## Existing work to reuse

| Project, standard or pattern | Link | What we reuse | Licence |
| --- | --- | --- | --- |
| MCP TypeScript SDK | https://github.com/modelcontextprotocol/typescript-sdk | One server that offers a tool per script | MIT |
| Claude Code hooks, GitHub Actions `run` | https://docs.github.com/actions | A command as a list of arguments, no shell | n/a |
| JSON Schema `pattern` | https://json-schema.org | Inputs checked before a script runs | n/a |
| Our connector store and gate | `docs/connectors.md`, ADR-0005 | Tool classes, host proxy, secrets, event log | Apache-2.0 |
| Our issue triggers | ADR-0006 | Triggers page, pause after failures | Apache-2.0 |

## Options

1. **Script tools plus tool jobs (chosen).** A `tools.yaml` in a connector folder lists scripts. One built-in MCP server offers them. A new trigger kind calls one tool on a schedule, with no agent.
2. **Only document how to write an MCP server.** No new code, but every company writes the same wrapper.
3. **Let agents run scripts as commands.** Already possible, but commands have no tool class, so the gate cannot tell a read from a write.

## Recommendation

Option 1, in six PRs (see `tasks.md`).

- **Script tools.** `integrations/<name>/tools.yaml` lists tools. Each has a name, a description, `run` (a list of arguments, run without a shell), `inputs` with a type and a `pattern`, and `timeout_seconds`. An input fills a whole argument, like `"{item}"`, never part of a shell line. Output is capped at 20 KB. The connector's `run` starts the built-in server. Tool classes stay in `connector.yaml`, and `factory integrations verify` checks that both files agree.
- **Own MCP servers.** A company that has one points `run` at it. Remote (HTTP) servers come later.
- **Tool jobs.** A trigger with `on: every`, `minutes` (5 or more), `then: tool`, `tool: <connector>/<tool>` and `args`. The Wizard runs it while it is open. Read tools run. Write tools run only when the `integrations` zone is auto. Irreversible and deny tools never run. Each run logs `job.ran`, `job.failed` or `job.refused`, and the last result goes to `.factory/jobs/<name>.json`. Three fails in a row pause the job.
- **Triggers page.** Tool jobs show next to issue triggers, with last run, result and a Run now button.

## Zones and autonomy

Touches `src/`, `wizard/`, `integrations/_templates/`, `factory/` schema and decisions, `test/` and `docs/`. A script tool gets no more access than any connector. A tool job runs without an agent, so the gate checks it on every run.

## Open questions

Lau asked for overnight work with the recommended answers (2026-12-15).

- [x] Remote MCP servers over HTTP: later
- [x] A job result opens an issue: not in round one
- [x] Jobs run when the Wizard is closed: no, same as issue triggers
- [x] Write jobs in auto zones: yes, against the sandbox only
