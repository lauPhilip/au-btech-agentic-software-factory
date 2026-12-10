# Proposal: Intake and numbers inside Factory Wizard (phase B)

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-10
- **Status:** approved

## Problem

The Classify station is only a line in `factory/stations.md`; no one runs it. The event log records every thread, but nothing turns it into numbers, so `docs/metrics.md` lists measures no tool computes. The log has no tokens or run time, so a company cannot see what agent work costs. And an install can start any number of threads at once, which overloads a laptop or a local model.

Tracking issue #228, sub-issues #229 to #232. Like phase A, all of it runs inside Factory Wizard (what adopters install), not in paid cloud CI.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| ACP `usage_update` and prompt `usage` | https://agentclientprotocol.com/protocol/v1/schema | Context size and cost the agent reports; tokens per turn (unstable field) | Apache-2.0 |
| OpenTelemetry GenAI semantic conventions | https://opentelemetry.io/docs/specs/semconv/gen-ai/ | Names for input, output and cached tokens | Apache-2.0 |
| DORA metrics | https://dora.dev/guides/dora-metrics/ | Lead time and change failure rate (our revert rate) | CC BY |
| GitHub issue triage bots (e.g. `actions/labeler`, Probot triage) | https://github.com/actions/labeler | Fixed label set; the bot only adds labels from that set | MIT |
| Kubernetes-style concurrency limits | https://kubernetes.io/docs/concepts/workloads/controllers/job/#parallel-jobs | A fixed number of slots; extra work waits in a queue | Apache-2.0 |
| Existing event log and export | `wizard/server/log.ts`, `src/events/export.ts` | `readLogs` and the event schema | Apache-2.0 |

## Options

1. **Build it in the Wizard and the factory CLI (recommended):** small modules next to the existing log, gate and thread tools. Low cost, no new services.
2. **Send events to an observability stack** (OpenTelemetry collector, Grafana): richer dashboards, but every adopter has to run and secure another service, and data leaves the laptop.
3. **Do nothing:** metrics stay a document, cost stays unknown, and too many threads slow the machine.

## Recommendation

Option 1, in seven small PRs, each with unit tests and a feature test.

1. **Thread capacity (#232).** `max_threads: 3` in `factory/wizard.yaml`. A new thread past the limit stays `queued` and starts when a slot frees. The Wizard logs `thread.queued` and `thread.dequeued` with the wait in seconds. The lead's per-project `max_parallel` stays as it is.
2. **Cost per thread (#231).** The runner logs `agent.usage` after each turn: run time, and tokens when the agent reports them (input, output, cached). The ACP `usage_update` the agent sends (context size and cost) is already logged. The thread header shows a short total such as "18k tokens, 6 min". Works for local models: they report time even when tokens are missing.
3. **Metrics command (#230).** `npm run factory -- metrics` reads `.factory/wizard/*.jsonl` and git history and prints: proposal approval rate, check failure rate, time waiting per state (queued, waiting for you, blocked), tokens and time per thread and per zone, revert rate from git, and rules turned into checks. Measures that need GitHub data (merge approval rate, lead time) are listed as "needs GitHub" until a later PR reads them through `gh`.
4. **Metrics panel (#230).** A small Numbers tab in the Wizard showing the same output.
5. **Classify tools (#229).** Two new lead tools: `list_new_issues` and `classify_issue`. The lead judges; the Wizard writes. `classify_issue` takes a verdict (`ready`, `needs-info`, `out-of-scope`), labels from a fixed list in `factory/wizard.yaml` (`classify.labels`), the zones touched and a reason. The Wizard adds the labels with `gh`, posts a short comment for `needs-info`, and logs `issue.classified`. The lead still never runs commands.
6. **Classify in the lead chat (#229).** A "Classify new issues" button in the lead chat that asks the lead to run the station.
7. **Docs.** `docs/metrics.md`, `docs/wizard.md` and `factory/stations.md` say what runs where.

Order: 1 and 2 first (they add the events), then 3 and 4, then 5 and 6. This fits around phase A: it adds `checks` and verify events that the metrics command will count when they land.

## Zones and autonomy

Touches `wizard/`, `src/`, `factory/` config and schema, `test/` and `docs/`. No new access for agents. Labels and comments are written by the Wizard with the person's own `gh` sign-in, only from the fixed label list.

## Open questions

- [ ] Should a cost figure in money show up when the agent reports one, or only tokens and time? This proposal shows money only when the agent sends it, and never guesses prices.
- [ ] Should `max_threads` default to 3? A local model may need 1.
