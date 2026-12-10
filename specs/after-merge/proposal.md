# Proposal: After the merge, deliver and follow up (phases C and D)

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-10
- **Status:** draft

## Problem

The factory stops at the merge. Nothing helps a company deploy, roll back or see what broke in production, so problems after a merge never flow back as new work. Secrets for connectors are long-lived environment variables. Reverts and reopened issues are not linked to the change that caused them, so revert rate in `docs/metrics.md` cannot be counted. Threads can open a second proposal or PR for an issue that already has one.

Tracking issues #233 (phase C: #234, #235, #236) and #237 (phase D: #238, #239). Everything runs inside Factory Wizard or the `factory` CLI, not in paid cloud CI. The template ships no deploy of its own: each company fills in its own commands.

## Existing work to reuse

| Project, standard or pattern | Link | What we would reuse | Licence |
| --- | --- | --- | --- |
| Spinnaker manual judgement | https://spinnaker.io/docs/guides/user/pipeline/managing-pipelines/ | A person approves each deploy step | Apache-2.0 |
| Argo Rollouts analysis | https://argoproj.github.io/argo-rollouts/features/analysis/ | Smoke check after deploy; roll back on failure | Apache-2.0 |
| GitHub Deployments API | https://docs.github.com/en/rest/deployments | Shape of a deploy record: environment, commit, state | n/a |
| Prometheus Alertmanager API v2 | https://prometheus.io/docs/alerting/latest/clients/ | First alert source; Grafana and others speak it too | Apache-2.0 |
| Alert fingerprint | Alertmanager | One issue per alert fingerprint, no duplicates | Apache-2.0 |
| AWS `credential_process` | https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sourcing-external.html | A command prints a token and when it expires | n/a |
| Vault dynamic secrets, cloud STS, GitHub App tokens | https://developer.hashicorp.com/vault/docs/secrets | What a company's mint command calls | various |
| DORA metrics | https://dora.dev/guides/dora-metrics-four-keys/ | Change failure rate and time to restore | n/a |
| `git revert` message | git | "This reverts commit X" links a revert to its change | GPL-2.0 (format only) |

## Options

1. **Hooks the company fills in, run by the Wizard and CLI (recommended):** a small `src/delivery/` module, config in `factory/delivery.yaml`, events in the existing log. Works with any deploy tool. Low cost.
2. **Adopt a deploy platform** such as Argo CD or Spinnaker: strong, but Kubernetes-centred and heavy for brownfield systems (mainframes, Windows servers, SaaS).
3. **Do nothing:** the factory ends at the merge and production problems stay outside it.

## Recommendation

Option 1, in seven small PRs, each with unit tests and a feature test.

1. **Proposal and task list (#305).** This PR.
2. **Delivery config and runner (#234).** `factory/delivery.yaml` lists environments. Each has `deploy`, `smoke` and `rollback` commands (with `{sha}` and `{previous}`), `secrets`, `hosts` and a timeout. The example in the template only prints what it would do. A plain module runs a deploy: deploy, then smoke, then rollback if smoke fails. It only deploys a commit that is on `main`, and an environment can list `before` commands (build, tests) that must pass at that commit first. Commands come from the main checkout. `factory deliver <env> [sha]` runs it from a terminal or a company's own scheduler. Events: `deploy.started`, `deploy.finished`, `deploy.rolled_back`, with commit, environment and who.
3. **Deliver station in the Wizard (#306).** Station 7 in `factory/stations.md`. A Deliver tab shows each environment, the deployed commit and the commit waiting. A person presses Deploy; the agent never can. Rollback runs without asking only when the environment says `rollback: auto` and every zone the change touched is level 3 or higher; otherwise it asks a person.
4. **Short-lived credentials (#236).** A secret can name a `mint` command that prints `{"value": "...", "expires_at": "..."}`, like AWS `credential_process`. The Wizard runs it just before a hook or connector starts, passes the value only to that process, and mints again when it expires. Nothing is written to disk. Agent processes no longer inherit secrets named in `connector.yaml` or `delivery.yaml`. `factory check connectors` warns about secrets without `mint` (an error once `status: reviewed`). Tokens live at most one hour.
5. **Production signals connector (#235).** `integrations/signals/`, our own MCP server with one read tool `signals_list_alerts`, for Alertmanager API v2 first. `factory signals pull` (and a Wizard button) turns firing alerts into issues labelled `signal`, one per fingerprint, with the last deploy of that environment so the Classify station sees what changed. Only alert name, severity, summary, time and allow-listed labels are copied, never raw payloads.
6. **Follow-up links (#238).** `src/events/followup.ts` reads reverts from git ("This reverts commit X"), finds the original PR and its zones, and reads reopened issues and their closing PR from GitHub. New events `change.reverted` and `issue.reopened` go into the schema and the research export, and Wizard rollbacks count too. The phase B `factory metrics` command (#230) can then count revert rate per zone.
7. **No duplicate proposals or PRs (#239).** Before a thread opens a proposal or PR for an issue, the Wizard looks for an open PR that closes the same issue, or a branch for it, and tells the thread to reuse it. The lead gets the same answer when it starts a thread. Logged as `duplicate.found`.

## Zones and autonomy

Touches `src/`, `test/`, `wizard/`, `integrations/signals/`, `factory/` config and schema, and `docs/`. Agents get no new access: deploys and rollbacks are run by the Wizard after a person presses a button, or by the CLI that a person or the company's scheduler runs. `factory/` is governance (level 1), so each config change there gets human review.

## Open questions

- [ ] Should a deploy also be written to the GitHub Deployments API, so it shows on GitHub? (Proposed: optional, off by default.)
- [ ] Rollback without asking: level 3 and `rollback: auto`, or always ask a person? (Proposed: level 3 and opt-in.)
- [ ] First alert source: Alertmanager API v2, or another one your case companies use (Azure Monitor, Sentry, Datadog)?
