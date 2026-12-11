# Deliver and follow up

Station 7 takes a merged commit to your own environments, checks it, and rolls it back if it breaks. The factory ships no deploy of its own. You write the commands; Factory Wizard and the `factory` CLI run them on your machine.

## Set up `factory/delivery.yaml`

One entry per environment:

```yaml
version: 1
branch: main
environments:
  - name: staging
    before:
      - npm test
    deploy: ./scripts/deploy.sh {sha} {env}
    smoke: ./scripts/smoke.sh {env}
    rollback: ./scripts/deploy.sh {previous} {env}
    on_smoke_fail: ask
    secrets: [DEPLOY_TOKEN]
    mint:
      DEPLOY_TOKEN: ./scripts/mint-deploy-token.sh
    timeout_minutes: 15
```

- `{sha}` is the commit to deploy, `{previous}` the last commit that deployed well, `{env}` the environment name.
- Only commits on `branch` are deployed. `before` commands must pass first.
- `smoke` is a quick check after the deploy. When it fails, `on_smoke_fail: ask` lets a person decide. `auto` rolls back at once, but only if every zone the change touched is level 3 or higher in `factory/autonomy.yaml`.
- `secrets` lists names, never values. `factory check delivery` validates the file.

## Deploy

- **Factory Wizard:** open the Deliver tab. It shows each environment, the commit it runs, and the commit waiting on the branch. Press Deploy or Roll back. When a smoke check fails, a card asks "Roll back now" or "Leave it". Agents have no tool for this; only a person presses the button.
- **Terminal or your own scheduler:** `npm run factory -- deliver staging [sha]`, or `deliver staging --rollback`.

Each run is logged as `deploy.started`, `deploy.finished` and `deploy.rolled_back` events, and in `.factory/wizard/deliver-<env>.jsonl`. Each run also writes a deploy record to `.factory/deploys/`: environment, commit, previous commit, who, times, steps, and the acceptance events for that commit.

## Short-lived tokens

A secret can name a `mint` command, in `delivery.yaml` or in a connector's `connector.yaml`. It prints the token, or `{"value": "...", "expires_at": "..."}` like AWS `credential_process`. The token may live at most 60 minutes. It is minted fresh before each step, passed only to that command, and never written to disk.

At start, Factory Wizard takes every secret a connector or deploy names out of its own environment, so agents never inherit them. `factory check connectors` flags a reviewed connector whose secrets have no `mint`.

## Follow up

- `npm run factory -- follow-up` finds reverted commits and reopened issues, and links each back to the PR that caused it (`change.reverted`, `issue.reopened`). The revert rate in [Metrics](metrics.md) uses these.
- `npm run factory -- signals pull` asks the `signals` connector for firing alerts in Prometheus Alertmanager and opens one issue per alert, labelled `signal`, for the Classify station. When the alert names an environment, the issue says which commit was deployed there last. Add `--dry-run` to see the issues first.

Rollback after a production alert stays a person's call. The factory does not watch production by itself.
