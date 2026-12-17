# Your own tools and tool jobs

Agents already call tools. They read and edit files, run commands and checks, and use connectors. This page shows two more things:

- **Your own tools.** Turn your scripts into tools that agents can call, with no server code.
- **Tool jobs.** Call one tool every few minutes, with no agent and no model.

Both follow the same rules as any connector. See [Connectors](connectors.md) and [ADR-0008](../factory/decisions/0008-tool-jobs.md).

## Turn your scripts into tools

Most companies already have scripts: a PowerShell report, a Python export, a SQL query. A script connector makes each one a tool.

```bash
npm run factory -- integrations new erp-reports scripts
```

This makes `integrations/erp-reports/` with a `connector.yaml`, a `tools.yaml` and an example script. List your scripts in `tools.yaml`:

```yaml
tools:
  - name: erp_stock_level
    description: Stock on hand for one item number
    run: [powershell, -NoProfile, -ExecutionPolicy, Bypass, -File, scripts/stock.ps1, -Item, "{item}"]
    inputs:
      item: { type: string, description: Item number, pattern: "[A-Z0-9-]{1,20}" }
    timeout_seconds: 30
```

- `run` is the command and its arguments. It runs from the connector folder, without a shell.
- `{item}` fills in an input. It is filled in only when the whole value matches `pattern`.
- Every text input needs a pattern. Keep it tight, such as an item number or a date.
- `integer` inputs take whole numbers only.
- Output past 20 KB is cut. A script that runs past its timeout is stopped.

Then sort every tool into a class in `connector.yaml`: read, write, irreversible or deny. Check both files agree:

```bash
npm run factory -- integrations verify erp-reports
```

Add the connector to a project from the **Store** page, as with any connector. Factory Wizard runs the script server itself, so you need no Node project of your own.

### Your own MCP server

Already have an MCP server that runs on your machine? Make a connector folder for it and point `run` at it, such as `uv run server.py`. Then list its tools in `connector.yaml` and run `integrations verify`.

Servers on your network, over HTTP, are not supported yet.

## Tool jobs

A tool job calls one connector tool on a timer. No agent runs, so it costs no tokens. Add it under `triggers:` in `factory/wizard.yaml`:

```yaml
triggers:
  - name: Stock check
    on: every
    minutes: 60
    then: tool
    tool: erp-reports/erp_stock_level
    args: { item: A-100 }
```

- `minutes` is 5 or more. The default is 60.
- `tool` is the connector folder and the tool name.
- `args` are the tool's inputs.

The Wizard runs a job while it runs, also when its window is closed (see [Keep jobs running](wizard.md#keep-jobs-running)). A job first runs when the Wizard starts, then every `minutes`.

### What may run

No person watches a job, so the gate checks every run:

| Tool class         | Manual zone | Auto zone                      |
| ------------------ | ----------- | ------------------------------ |
| read               | runs        | runs                           |
| write              | refused     | runs, against the sandbox only |
| irreversible, deny | refused     | refused                        |

The zone is the one that holds `integrations/<connector>/` in `factory/autonomy.yaml`. Switch it to manual and write jobs stop at once. A closed zone runs nothing.

### What you see

- Each run logs `job.ran`, `job.failed` or `job.refused` in the event log.
- The last result is in `.factory/jobs/<job>.json`.
- Three fails in a row pause the job. A run by a person that works starts it again.
- The **Triggers** page lists each job with its runs today and its last run. **Run now** runs it at once.

## Job issues

A job can open a GitHub issue when something needs work. People and [issue triggers](wizard.md#triggers) then pick it up like any issue. It is off until a job sets `issue:`:

```yaml
triggers:
  - name: Stock check
    on: every
    then: tool
    tool: erp-reports/erp_stock_level
    args: { item: A-100 }
    issue: match
    issue_match: "LOW|OUT"
    issue_label: factory
```

| Setting        | What it does                                                                   |
| -------------- | ------------------------------------------------------------------------------ |
| `issue`        | `paused`: after three fails in a row. `failed`: on a fail. `match`: see below. |
| `issue_match`  | For `issue: match`. A pattern; a result that matches it opens an issue.        |
| `issue_label`  | An extra label. `factory` lets a label trigger pick the issue up.              |
| `issue_output` | `false` keeps the result out of the issue. Use it for a public repo.           |

Start with `issue: paused`, so a one-off blip opens nothing.

### Guards

So a job never floods your issues:

- One open issue per job. Every job issue has the label `factory-job` and a hidden line with the job's name.
- At most one new issue per job a day, and three a day over all jobs.
- The `factory/STOP` file stops new issues.
- When the job works again, the Wizard comments once on its open issue. It never closes it: you or the factory do that.

The issue holds the job, tool, time, fails in a row and the first 1,000 characters of the result. Connector secrets and anything that looks like a key are replaced with `***` first. The Wizard opens the issue with your `gh` sign-in.

Each step logs `job.issue`, `job.issue_skipped` (with the reason) or `job.issue_failed`. What is open is in `.factory/jobs/issues.json`. See [the proposal](../specs/job-issues/proposal.md).
