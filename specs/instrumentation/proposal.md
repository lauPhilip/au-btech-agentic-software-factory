# Proposal: Research instrumentation, what the factory records for a case study

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-10
- **Status:** approved

## Problem

A case study of how organisations build, govern and sustain agentic development needs a trace of who decided each step: a person, the agent, a zone gate or the configuration, at which autonomy level and in which zone. Issue #97, tracking issue #96.

Today the Wizard writes one JSON line per event to `.factory/wizard/<session>.jsonl` (`wizard/server/log.ts`). It has four gaps:

- **No schema or version.** `type` is any string and `data` is whatever the emitter passes, so logs from different Wizard versions cannot be compared.
- **Automatic decisions are invisible.** When the zone gate or the config allows or denies a tool call, nothing says so. Only human answers are tagged, always as `human`.
- **No zone or level on events.** A decision in a level 1 zone looks the same as one in a level 3 zone.
- **No consent step and no export.** Prompts and paths are stored verbatim, and there is no clean file to hand to a study.

Autonomy changes and decision records already live in git (`factory/autonomy.yaml`, `factory/decisions/`), and `docs/metrics.md` defines PR-level metrics from GitHub. Those need no new logging.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| Claude Code telemetry | https://code.claude.com/docs/en/monitoring-usage | The `source` of each tool decision (`config`, `hook`, `user_permanent`, `user_temporary`, `user_reject`, `user_abort`); off by default, prompt text redacted by default | Docs only |
| OpenTelemetry GenAI agent spans | https://github.com/open-telemetry/semantic-conventions-genai | Span names (`invoke_agent`, `execute_tool`, `plan`) for an optional later export; content capture is opt-in. Still in Development status | Apache-2.0 |
| OCEL 2.0 | https://arxiv.org/abs/2403.01975 | Object-centric event log format, so the study can run process mining over threads, issues, PRs and zones | CC BY 4.0 (spec) |
| W3C PROV | https://www.w3.org/TR/prov-overview/ | The idea that an agent acts on behalf of a person: each event names who started the thread | W3C |

No existing format covers decision rights between people and agents, so we borrow parts and keep our own small schema.

## What the study needs to see

| Lens | Question the log helps answer | Events that answer it |
| --- | --- | --- |
| Sensing | Which work do people hand to agents, and which do they keep? | `thread.started`, proposals opened per zone |
| Seizing | Where do people approve, reject or override the agent? | `decision` with `actor` and `source`, proposal decisions, PR outcomes |
| Reconfiguring | When and why does autonomy change? | `autonomy.changed` per zone (from git), new decision records |
| Socio-technical | How are decision rights split between person, agent, gate and config? | Share of `decision` events by `actor`, per zone and level, over time |
| Sustaining | Does use continue after the first experiments? | Threads per week, metrics in `docs/metrics.md` over time |

The log is one source next to interviews, observation and documents. It never stands alone as the basis for a claim about a person.

## Options

1. **Extend the existing local log:** one versioned schema, three modes, a git reader and an export. Small, stays on the machine, agent-neutral.
2. **OpenTelemetry first:** emit GenAI spans to a collector. Reuses adopters' observability stacks, but the conventions are unstable, built for operations rather than governance, and need a collector.
3. **Do nothing:** keep free-form logs. The study would rely on interviews and GitHub data only and lose the gate and config decisions.

## Recommendation

Option 1.

1. **One versioned event schema.** `factory/events.schema.json` defines an envelope and a closed list of event types; the TypeScript types match it.

   ```json
   {"schema": 1, "at": "2026-12-10T10:31:02Z", "session": "9f2…", "type": "decision",
    "actor": "gate", "source": "zone:governance level:1", "on_behalf_of": "p-03",
    "zone": "governance", "level": 1,
    "data": {"subject": "tool:edit factory/autonomy.yaml", "outcome": "ask"}}
   ```

   `actor` is `human`, `agent`, `gate` or `config`. `source` names the rule or the kind of human answer. `zone` and `level` come from `factory/autonomy.yaml` at the time. v1 types: `thread.started`, `thread.state`, `prompt`, `tool.call`, `decision`, `proposal.decision`, `checks`, `pr.opened`, `agent.stop`.

2. **Three modes instead of true or false.** Decided by @lauPhilip on 2026-12-10: `local` is the default, `research` is strictly opt-in.

   | Mode | What is written | Prompt and file content | Consent prompt |
   | --- | --- | --- | --- |
   | `off` | Nothing | None | No |
   | `local` (default) | All events, for the developer's own review | Kept locally | No |
   | `research` | All events, with a participant code | Kept locally, removed on export unless the participant agrees | Yes, on first start |

3. **Autonomy changes from git.** A reader turns the history of `factory/autonomy.yaml` and `factory/decisions/` into `autonomy.changed` and `decision.recorded` events. It also works backwards over history from before the study.

4. **Pseudonymised export.** `npm run factory -- export-events` merges Wizard logs and git events, replaces names, emails and paths with stable codes, drops prompt and file content by default, and writes CSV and OCEL 2.0 JSON. The participant hands the file over; the factory never sends it.

An OpenTelemetry export (#103) waits until someone needs it.

## Plan

| Issue | PR |
| --- | --- |
| #97 | This proposal |
| #98 | Event schema v1 and typed log |
| #99 | Gate and config decisions with `actor` and `source` |
| #101 | `event_log: off \| local \| research` and the consent prompt |
| #100, #102 | Git reader for autonomy changes, and `export-events` |
| #104 | Docs: research use, consent template, data handling |

The Wizard is being built in parallel (#72 to #90). PRs touching `wizard/server/` branch from the latest `main` and stay small.

## Zones and autonomy

`docs` (level 3) for this proposal and the docs PR. `wizard` (level 2) for the log, gate and consent changes. `tooling` (level 2) for the export. `governance` (level 1) for `factory/events.schema.json` and `factory/wizard.yaml`, which need a human review.

## Open questions

- [x] Default mode: `local` on, `research` opt-in (decided 2026-12-10)
- [ ] Prompt text in research mode: dropped on export by default, kept only with a separate yes from the participant?
- [ ] Does the study's data management plan or ethics approval set where exported files are stored and for how long?
- [ ] Consent from the organisation once and from each developer on first start, or only one of them?
- [ ] Should the study include other ACP agents, such as Codex or Copilot?
