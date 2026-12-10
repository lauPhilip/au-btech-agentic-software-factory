# Signals feature map

What an agent needs to know before working with production signals. The people who run production own this file; agents add what they learn.

## What it is

Firing alerts from [Prometheus Alertmanager](https://prometheus.io/docs/alerting/latest/clients/) through its API v2 (`GET /api/v2/alerts`). Grafana Alerting and other tools offer the same API. The connector is our own code and only reads.

## Access

- Set `--url` in `connector.yaml` and the same host under `hosts`.
- If Alertmanager sits behind a token, set `SIGNALS_TOKEN`. Once the connector is reviewed, give it a `mint` command so the token is short-lived.

## What leaves the alert system

Only the fingerprint, alert name, severity, summary (first 300 characters), start time and the labels `environment`, `env`, `service`, `job` and `team`. Nothing else.

## From alert to issue

`npm run factory -- signals pull` lists firing alerts and opens one issue per fingerprint, labelled `signal`. It skips a fingerprint that already has an open issue. When the alert's `environment` (or `env`) label names an environment in `factory/delivery.yaml`, the issue says which commit was deployed there last, so the Classify station sees what changed.

Run `npm run factory -- signals pull --dry-run` first to see which issues it would open.

## Tool classes and why

| Tool | Class | Why |
| --- | --- | --- |
| `signals_list_alerts` | read | Reads alerts, changes nothing. Silencing or closing alerts stays with people. |

## Known quirks

- Add quirks here as you find them, with the date and who found them.

## Who to ask

The connector owner in `connector.yaml`.
