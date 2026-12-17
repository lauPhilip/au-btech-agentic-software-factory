# Salesforce feature map

What an agent needs to know before working with Salesforce. The system owner owns this file; agents add what they learn.

## What it is

Salesforce is a CRM. This connector is our own MCP server in `src/`. It calls only the REST API on the org's own My Domain host. Read tools send GET, and the two write tools send POST or PATCH.

## Access

1. Use a sandbox or a free Developer Edition org, never production.
2. Make an integration user with a minimal profile or permission set: read access to only the objects the factory needs. For the write tools, also create on Case and edit on Opportunity. What this user can see is what the agent can see.
3. In Setup, External Client App Manager, make an app with OAuth. Turn on the client credentials flow and set the integration user as the run-as user. Scope: `api`.
4. In the Wizard Store, open this card's Connect form. Fill in the My Domain host, the consumer key and the consumer secret.

The Wizard mints a token of at most 60 minutes with `factory token oauth` each time the connector starts. The connector never sees the secret.

## Tools now

All read.

| Tool | API |
| --- | --- |
| `sf_list_objects` | `GET /sobjects`, queryable objects only |
| `sf_describe_object` | `GET /sobjects/{object}/describe`, fields only |
| `sf_query` | `GET /query?q=SELECT ...` |
| `sf_get_record` | `GET /sobjects/{object}/{id}` |

`sf_query` only takes SELECT queries. SOQL cannot change data, and the integration user's rights limit what it sees. Add `LIMIT` to keep answers small.

Write tools, off until `SF_WRITES` is `on` in the Connect form. A person approves each call.

| Tool | Class | API | Why this class |
| --- | --- | --- | --- |
| `sf_create_case` | write | `POST /sobjects/Case` | The case can be edited or closed |
| `sf_update_opportunity_stage` | write | `PATCH /sobjects/Opportunity/{id}` with `StageName` | The opportunity can be moved back |

Flows and assignment rules may react to a new case or a stage change. Use a sandbox.

## Tools later, already classified

| Tool | Class | Why |
| --- | --- | --- |
| Create a task or case comment | write | Can be deleted |
| Convert a lead | irreversible | Cannot be undone |
| Delete a record | deny | Not for agents |

## Things to know

- The API version is a setting (`v62.0` by default). Older versions keep working for years.
- Test answers in `test/answers.json` are shaped from Salesforce's REST API docs, not recorded from a live org.
