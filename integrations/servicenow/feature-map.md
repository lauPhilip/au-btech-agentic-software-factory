# ServiceNow feature map

What an agent needs to know before working with ServiceNow. The system owner owns this file; agents add what they learn.

## What it is

ServiceNow runs IT service management: incidents, changes, problems and the CMDB. This connector is our own MCP server in `src/`. It calls only the company's instance at `<instance>.service-now.com` and sends only GET requests to the Table API.

## Access

1. Use a free Personal Developer Instance or a test instance, never production.
2. Make an integration user with read roles on only these tables: `incident`, `change_request`, `problem`, `cmdb_ci`, `kb_knowledge`.
3. In System OAuth, Application Registry, make an OAuth API endpoint for external clients that uses the client credentials grant, with the integration user as its user.
4. In the Wizard Store, open this card's Connect form. Fill in the instance name, the client ID and the client secret.

The Wizard mints a token of at most 60 minutes with `factory token oauth` each time the connector starts. The connector never sees the secret.

## Tools now

All read. List tools take `query` (an encoded query such as `active=true^priority=1`), `limit` (default 20), `offset` and `fields`.

| Tool | Table |
| --- | --- |
| `sn_list_incidents`, `sn_get_incident` | `incident` |
| `sn_list_changes` | `change_request` |
| `sn_list_problems` | `problem` |
| `sn_list_config_items` | `cmdb_ci` |
| `sn_list_knowledge` | `kb_knowledge` |

Incidents and articles hold text people wrote, so they are tagged as outside content. Incidents also name callers, so they are private data. Pairs well with the signals station: an alert can point at an incident.

## Tools later, already classified

| Tool | Class | Why |
| --- | --- | --- |
| Add a work note to an incident | write | Can be edited, sandbox only |
| Resolve or close an incident | irreversible | Notifies people and stops their work |
| Approve a change | irreversible | Starts real work |
| Any table by name | deny | Too wide for agents |

## Things to know

- Test answers in `test/answers.json` are shaped from ServiceNow's Table API docs, not recorded from a live instance.
