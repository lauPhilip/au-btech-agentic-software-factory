# Tasks: a slim prompt for small local models

Parent issue: see the proposal PR. One issue and one PR each.

1. Proposal and tasks (this PR).
2. Slim mode: `prompt: slim | full` on agent profiles (slim by default when `local: true`); the runner sends a short system prompt, a short tool list and no thinking to claude-agent-acp, for the lead and for threads. Unit tests in `test/agents.test.ts` and `test/gate.test.ts`.
3. Feature test: the fake agent reports the system prompt kind and tools it got; a local profile's lead and thread show slim. Docs: `docs/agents.md` and the `factory/wizard.yaml` comment, with `OLLAMA_CONTEXT_LENGTH=16384` for slim.
4. `test/demo/prompt-size.ts`: runs the pinned claude-agent-acp against a fake model server and prints the table in the proposal for full and slim.
5. Lau re-runs `test/demo/eshop-local.ts` on their PC with qwen3:4b (not done by a thread).
