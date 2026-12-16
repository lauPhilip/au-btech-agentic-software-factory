# Proposal: a slim prompt for small local models

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-16
- **Status:** approved (Lau's standing OK for tonight's work)

## Problem

On Lau's PC, qwen3:4b took 25 minutes to answer as lead. After a nudge it called the file Write tool with thread fields 9 times. In CI it never answered in 45 minutes. A free local model should be able to start a thread.

## What we measured

We pointed the pinned `claude-agent-acp@0.116.0` at a fake model server and saved the first real request, with the lead's primer for this repo. Clean env, Linux. Tokens are characters / 4.

| Session | System prompt | Tools | Messages | Total |
| --- | --- | --- | --- | --- |
| Lead today | 13.2k chars | 12 built-in, 31k chars | 11k chars | ~13.8k tokens |
| Lead, slim | 6.0k chars (our primer) | 9 Wizard tools, 4.3k chars | 1k chars | ~2.8k tokens |
| Thread today | 13.2k chars | 12 built-in, 31k chars | 10.8k chars | ~13.8k tokens |
| Thread, slim | 0.6k chars | 6 built-in, 11.6k chars | 1.7k chars | ~3.5k tokens |

Three findings, most important first:

1. **The lead cannot see the thread tools.** Claude Code hides MCP tools behind `ToolSearch` when there are many tools. The `mcp__wizard__*` tools are only names in a list; the model must call `ToolSearch` first to load them. A 4B model never does. It sees `Write` and fills it with thread fields. That is the bug we saw.
2. **The prompt is about 5 times too big.** Claude Code's own system prompt, 12 built-in tools (Agent, Workflow, ScheduleWakeup and others the lead may not use) and long reminders come to ~14k tokens before the user says anything. On a CPU, reading that prompt alone takes many minutes for a 4B model.
3. **Thinking is on.** Every request asks for adaptive thinking at high effort. qwen3 then thinks at length before each step, which is slow on a CPU.

## Fit with intent

- Verdict: go. Goal: Safe agent work in old code. Bet: Local-first factory (code and cost stay with the company).
- Says no to: building our own agent; we keep claude-agent-acp and only change the options it already takes.
- Cheapest test: re-run `test/demo/eshop-local.ts` on Lau's PC with the slim profile.

## Kill criteria

If qwen3:4b with the slim prompt still offers no thread within 10 minutes on Lau's PC by 2026-12-31, we stop tuning for 4B models and say "8B or bigger" in the docs.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| claude-agent-acp `_meta` | https://github.com/agentclientprotocol/claude-agent-acp | `systemPrompt` as a string replaces the Claude Code prompt; `claudeCode.options` passes `tools`, `disallowedTools` and `thinking` to the Agent SDK | Apache-2.0 |
| Claude Agent SDK options | https://docs.claude.com/en/docs/agent-sdk/typescript | `tools` limits built-in tools; `thinking: { type: "disabled" }` | Anthropic terms |
| Ollama context length | https://docs.ollama.com/context-length | `OLLAMA_CONTEXT_LENGTH`; a smaller prompt needs less | MIT |

## Domain examples

None.

## Options

1. **Slim mode on the agent profile (recommended):** a new `prompt: slim | full` setting on each profile in `factory/wizard.yaml`, slim by default for `local: true` profiles. In slim mode the Wizard sends its own short system prompt, a short tool list and no thinking. Small code change in the runner, no new package.
2. **A different agent for local models** (for example an Ollama-native ACP agent): fewer tokens, but a second agent to pin, gate and test, and the zone gate would need to learn its tool calls.
3. **Do nothing:** local profiles keep needing 30B models and a GPU.

## Recommendation

Option 1. In slim mode:

- **Lead:** system prompt is the primer (role, rules, project context) plus the untrusted text rule and one plain line: "To get work done, call mcp__wizard__start_thread with a title and a task." No built-in tools (`tools: []`), so the 6 thread tools load directly, with no ToolSearch. The station tools (classify, grill, list new issues) are left out; Classify and Grill need a stronger model.
- **Thread:** a short coding prompt, and only Read, Write, Edit, Bash, Glob and Grep, plus the connectors the thread already gets.
- **Both:** thinking off. Closed-zone deny rules and user-only settings stay as today.
- `prompt: full` keeps today's behaviour for a big local model. Commercial profiles stay full.
- The docs say a slim local model needs only `OLLAMA_CONTEXT_LENGTH=16384`, which also saves memory.
- `test/demo/prompt-size.ts` repeats the measurement above, so a future agent upgrade that grows the prompt shows up.

We keep the tool names: the problem was that the model could not see them, not their names.

## Zones and autonomy

Touches `wizard/` (Wizard code), `test/`, `docs/` and `factory/wizard.yaml` (manual zone: comment and profile only). No extra access needed.

## Open questions

- [x] Default slim for every local profile? Yes; `prompt: full` opts out. (Picked for Lau overnight.)
