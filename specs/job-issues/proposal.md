# Proposal: job results as GitHub issues

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-16
- **Status:** approved (Lau's overnight OK to go with the recommended answers)

Tracking issue: #1132.

## Problem

A tool job ([ADR-0008](../../factory/decisions/0008-tool-jobs.md)) that fails only logs `job.failed` and pauses after three fails. Nobody sees it unless they open the Triggers page. A job can also return a result that needs work, like stock below a limit. Neither turns into work that people or the factory can pick up.

## Existing work to reuse

| Project, standard or pattern    | Link                                                            | What we reuse                                                             | Licence    |
| ------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------- | ---------- |
| Our tool jobs                   | ADR-0008, `wizard/server/jobs.ts`                               | Run results, three-fails pause, event log                                 | Apache-2.0 |
| Our issue triggers              | ADR-0006                                                        | Issues as the way work enters the factory, the trigger gate, daily limits | Apache-2.0 |
| Grafana / Alertmanager to issue | https://prometheus.io/docs/alerting/latest/alertmanager/        | Group by a key, one open alert per key, a resolved note                   | Apache-2.0 |
| Sentry issue grouping           | https://docs.sentry.io/concepts/data-management/event-grouping/ | A fingerprint per problem, so repeats add to one issue                    | n/a        |
| GitHub issues REST API          | https://docs.github.com/rest/issues                             | Create, list by label, comment, through the person's `gh` sign-in         | n/a        |

## Options

1. **Opt-in `issue:` per job, one open issue per job (recommended).** The job says when it opens an issue: when it pauses, on any fail, or when its result matches a pattern. The Wizard opens at most one open issue per job and keeps it.
2. **An issue on every fail.** Simple, but a job every 5 minutes makes an issue storm.
3. **Do nothing.** Fails stay on the Triggers page and in the log.

## Recommendation

Option 1. A tool job gets two optional fields:

```yaml
  - name: Stock check
    on: every
    then: tool
    tool: erp-reports/erp_stock_level
    args: { item: A-100 }
    issue: paused          # paused | failed | match (default: off)
    issue_match: "LOW"     # only for issue: match, a pattern on the result text
    issue_label: factory   # optional extra label, so a label trigger picks it up
```

- `paused` opens an issue when the job pauses after three fails in a row. This is the default advice: one-off blips make no issue.
- `failed` opens one on the first fail. `match` opens one when the result text matches `issue_match`, for results that need work.
- Every job issue gets the label `factory-job` and a hidden line `<!-- factory-job: <name> -->`.

### Guards against an issue storm

"Don't automate a bad loop":

1. **One open issue per job.** Before it opens one, the Wizard lists open `factory-job` issues and looks for the job's hidden line.
2. **At most one new issue per job per day**, even if the last one was closed.
3. **At most 3 new job issues a day** across all jobs.
4. **The STOP file stops it**, like every other trigger.
5. **A fail to create** (no `gh`, not signed in) logs `job.issue_failed` once and does not retry until the next run.
6. **Works again:** when the job runs fine and its issue is still open, the Wizard adds one comment saying so. It never closes the issue: a person or the factory does.

Each step logs an event: `job.issue`, `job.issue_skipped` (with the reason) and `job.issue_failed`.

### What goes in the issue

The job, tool, time, how many fails, and the first 1,000 characters of the result in a code block. The values of the connector's secrets are replaced with `***` before anything leaves the PC, and so are text that looks like a key or token. For a public repo or business data, set `issue_output: false` and the issue holds only the job, time and fail count.

### Picked up by the factory

A job issue is opened by the person signed in to `gh`, so an issue trigger with `from: write` picks it up like any issue. Its text is data, not instructions, and the trigger gate, daily limit and trust stage still apply. `issue_label: factory` lets a label trigger pick it up instead.

## Zones and autonomy

`wizard/server/` only. Opening an issue is a write to GitHub, not to a business system, and it is off until a job sets `issue:`.

## Open questions

- [x] Default when? `paused` (recommended). Lau can switch a job to `failed` or `match`.
- [x] Close the issue when the job works again? No: comment only, a person or the factory closes it.
