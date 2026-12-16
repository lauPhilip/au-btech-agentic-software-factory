# Choose an agent

The Wizard runs any agent that speaks the [Agent Client Protocol](https://agentclientprotocol.com) (ACP). `factory/wizard.yaml` lists the agents you can use, and `agent:` there names the default.

| Profile | Agent | Model runs | Sign in with |
| --- | --- | --- | --- |
| `claude` (default) | Claude Code | Anthropic's cloud | Claude account or `ANTHROPIC_API_KEY` |
| `codex` | Codex CLI | OpenAI's cloud | ChatGPT account or `OPENAI_API_KEY` |
| `gemini` | Gemini CLI | Google's cloud | Google account or `GEMINI_API_KEY` |
| `local` | Claude Code | your own machine, through Ollama | nothing |

## Pick one per project

A project picks its agent when you create it. Add `agent:` to its `project.yaml`:

```yaml
name: payroll
agent: local
```

The project's lead and all its threads use that agent. Without `agent:`, the project uses the default from `factory/wizard.yaml`. `npm run factory -- check projects` fails if the name is not in `agents`.

A project can also fix the model, so everyone on it uses the same one. This is optional. Without it, each person picks a model on their own machine in the Wizard's Agent box (Project tab).

```yaml
agent: local
model: qwen3:8b
```

`model:` only works with an agent that takes a model (`model_env` in `factory/wizard.yaml`), and the check fails otherwise.

## Commercial agents

Sign in from the Wizard's Project tab: pick the agent in the Agent dropdown, press **Sign in** under it and finish in the window that opens. The Wizard keeps these logins in its own folder (`agent-homes/` in its app data, set by `home_env` in `factory/wizard.yaml`), apart from the CLIs you may also use in a terminal. So a login in a terminal does not sign in the Wizard, and signing out of the Wizard does not sign out your terminal.

The Wizard checks each agent on its own. An agent that does not answer within 60 seconds shows "can't start" in the dropdown. Pick it to see its error. The first run can be slow while `npx` downloads it, so press Check again. Change the limit with `agent_check_seconds` in `factory/wizard.yaml`. A slow machine may need a higher limit.

An API key works for all three and is the safest choice for company use. Type it under "Use an API key instead" in the Agent box, or set it in your environment. The Wizard keeps it in the OS secure store; with no secure store it does not save it. Some providers limit how a personal plan may be used through other apps, so check their terms before you rely on one.

The setup bar at the top of the Wizard shows GitHub while `gh` is not signed in. Press **Sign in to GitHub** there to run `gh auth login`. The Wizard does not sign GitHub out on its own.

## Agent packages are checked by hash

The Wizard installs each pinned agent once in its own folder. `factory/agents.lock.json` holds an npm lockfile for each pin, with a hash for every package. The Wizard installs a locked agent with `npm ci`, which stops if a package does not match its hash. Until the install is done, the agent starts through `npx` as written.

When you change a version in `factory/wizard.yaml`, update the lock and commit it:

```sh
npx tsx wizard/agents-lock.ts
```

An agent with no lock still installs, but nothing checks its hashes.

## Sign out after idle time

The Wizard signs you out of its agents after 30 idle minutes with no agent running. It also signs out when the screen locks while no agent runs. It deletes its own agent logins and forgets typed API keys. Your model picks stay. It never signs out while a lead or thread is working. It also waits while a [night shift](wizard.md#night-shift) runs or has ready issues for tonight. The idle clock starts when the last one stops. Two minutes before, it shows a warning, and any use of the computer resets the clock.

```yaml
sign_out_after_minutes: 30   # 0 turns off the idle sign-out; a fraction such as 0.5 works too
sign_out_on_lock: true
```

Keys set in your environment and local models are not touched, since the Wizard did not store them.

## Local model

Use a local model when code must not leave the machine. It is slower and weaker than the cloud agents, especially on long, multi-step changes in legacy code.

### Hardware

| Machine | What to expect |
| --- | --- |
| No graphics card, 16 GB RAM | Only small models such as `qwen3:8b`. A few words per second. Good for trying the setup, not for real work. |
| Graphics card with 24 GB | `qwen3-coder:30b` or `devstral:24b`. Usable for small, clear tasks. |
| 32 GB or more, or a shared server | Larger or less compressed models. Closest to cloud quality. |

### Set up Ollama on Windows

1. Install Ollama from [ollama.com](https://ollama.com/download) or with `winget install Ollama.Ollama`. It runs in the background on `http://localhost:11434`.
2. Download a model: `ollama pull qwen3-coder:30b` (or `ollama pull qwen3:8b` on a laptop).
3. Give the model room to work. In Windows settings, add the user environment variable `OLLAMA_CONTEXT_LENGTH` = `16384`, then restart Ollama. That is enough with the slim prompt below and saves memory. Use `65536` with `prompt: full`.
4. If you picked another model, change `ANTHROPIC_MODEL` under `agents.local.env` in `factory/wizard.yaml`.
5. Set `agent: local` in the project's `project.yaml`.

The `local` profile runs the same Claude Code agent as `claude`, but sends every request to Ollama. Ollama speaks the same API as Anthropic, so the zone gate, the event log and approvals all work the same. See [Ollama's Claude Code guide](https://docs.ollama.com/integrations/claude-code).

### The slim prompt for small models

Local profiles use the slim prompt unless you set `prompt: full`. Claude Code's own prompt and tools come to about 14,000 tokens. It also hides the Wizard's thread tools until the model looks them up. A small model such as `qwen3:4b` cannot cope: it is slow, and it calls the wrong tool. With the slim prompt:

- The lead gets the Wizard's short role and project context, and only the thread tools. It is told to start a thread for any work. Classify and Grill need `prompt: full` and a stronger model.
- A thread gets a short coding prompt and six tools: Read, Write, Edit, Bash, Glob and Grep, plus its connectors.
- Thinking is off.

The first request drops to about 2,500 tokens for the lead and 3,500 for a thread. The zone gate, closed zones and approvals work the same. In the event log, `lead.started` and `session.started` carry `slim: true`.

To see the sizes yourself, for example after an agent upgrade, run `npx tsx test/demo/prompt-size.ts`. It runs the local profile's agent against a fake model server on this machine. It prints a table for the lead and a thread, full and slim.

```yaml
agents:
  local:
    prompt: full   # for a big model such as qwen3-coder:30b on a GPU; slim is the default for local profiles
```

### LM Studio instead of Ollama

Start LM Studio's local server, then change the `local` profile's env to `ANTHROPIC_BASE_URL: http://localhost:1234` and `ANTHROPIC_AUTH_TOKEN: lmstudio`. See [LM Studio's Claude Code guide](https://lmstudio.ai/docs/integrations/claude-code).

## Keep secrets away from agents

A zone with `closed: true` is closed to agents. The gate refuses any tool call that names a file there, without asking. The template ships a `secrets` zone for `.env` files, keys and certificates, and any `secrets/` folder. Add your own paths to it.

A shell command that names no file still goes to a person, so check commands like `cat .env` before you allow them.

## Limit where agents can connect

The Wizard starts every agent behind its local proxy. Agents can reach only the hosts in `agent_hosts` in `factory/wizard.yaml`, plus this machine. Left out, the list is the model APIs (Anthropic, OpenAI, Google) and GitHub. It also has the npm, NuGet and PyPI package registries, so a thread can restore packages and run tests. A refused host is logged as `agent.blocked`, so you can see what to add. Git uses the proxy too, so a thread can `git push` its branch and open its draft PR from the Wizard. For that, the Wizard sets `GIT_HTTP_PROXY_AUTHMETHOD=basic`.

This stops an agent that read a harmful page from sending your code somewhere else. Set `agent_hosts: any` to turn it off.

## Keep sensitive code on local agents

Mark a zone in `factory/autonomy.yaml` with `local_only: true`:

```yaml
  - name: payroll
    paths: ["payroll/**"]
    mode: auto
    owner: "@payroll-team"
    local_only: true
    gates: [ci, human-review]
```

The gate then refuses any agent that is not local when it tries to touch files in that zone. A shell command that names no file goes to a person. An agent counts as local only if its profile says `local: true` and every `*_BASE_URL` or `*_HOST` in its env points to this machine.

This rule stops normal tool use. It is not a sandbox. If code must never leave the machine, run the whole project on `agent: local`.
