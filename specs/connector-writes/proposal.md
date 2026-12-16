# Proposal: write tools for business connectors

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-16
- **Status:** approved (Lau's overnight go-ahead, 2026-12-16; recommended answers used)

## Problem

Our business connectors only read. An agent can find an unpaid invoice or an open ticket, but it cannot draft the invoice or add a note to the ticket. Lau asked for write tools, each behind an approval. Tracking issue: #1151. Decision record: ADR-0009.

## Existing work to reuse

| Project, standard or pattern | Link | What we reuse | Licence |
| --- | --- | --- | --- |
| MCP tool annotations | https://modelcontextprotocol.io/specification/2025-06-18/server/tools | `readOnlyHint: false`, `destructiveHint` on updates | MIT |
| Our tool classes | `integrations/README.md` | `write` asks a person, `irreversible` needs the owner | Apache-2.0 |
| Our gate and modes | ADR-0005, `wizard/server/gate.ts` | Connector writes ask in manual and auto mode | Apache-2.0 |
| Our tool jobs gate | ADR-0008, `wizard/server/job-gate.ts` | A job may call a write tool only in an auto zone | Apache-2.0 |
| Lethal trio check | `src/trio.ts` | Write tools count as a way out; a project then needs `allow_trio` | Apache-2.0 |
| Vendor APIs | e-conomic, Dinero, Business Central v2.0, Jira v3, ServiceNow Table API, HubSpot CRM v3, Salesforce REST | One create or update call per tool | n/a |

## Domain examples

None in `domain/` yet. Each connector's `feature-map.md` lists its writes and why each is `write`, not `irreversible`.

## Options

1. **A few reversible writes per system, with a second lock (chosen).** Two or three high-value writes per connector. All are `write`: drafts, new records, comments and field updates that a person can change back. Nothing that books, sends, pays or deletes. Each write still asks a person. On top, write tools stay off until the person sets `<NAME>_WRITES` to `on` in the Connect form, which says "test or sandbox account only".
2. **Writes with no second lock.** Simpler, but a person who connects a real account by mistake is one click from changing it.
3. **Add irreversible tools now too** (book invoice, send invoice). High value, but one wrong click lands in the books. Wait until a company has tried the reversible ones.

## Recommendation

Option 1. Shared code in `integrations/_lib` serves write tools next to read tools, checks inputs before any call, and refuses all writes while the lock is off. The gate gives write tools their own reason ("connector write tool"), so the approval card says in plain words that it changes data in a connected system. One connector per pull request.

| Connector | Write tools |
| --- | --- |
| e-conomic | `economic_create_customer`, `economic_create_draft_invoice` |
| Dinero | `dinero_create_contact`, `dinero_create_draft_invoice` |
| Business Central | `bc_create_customer`, `bc_create_sales_invoice` (draft, with lines) |
| Jira | `jira_create_issue`, `jira_add_comment` |
| ServiceNow | `sn_create_incident`, `sn_add_work_note` |
| HubSpot | `hubspot_create_contact`, `hubspot_update_deal_stage` |
| Salesforce | `sf_create_case`, `sf_update_opportunity_stage` |

Later: SAP S/4HANA (needs a CSRF token per write), SAP Business One, SharePoint, and the connectors the "next five" work adds.

## How approvals and sandbox rules apply

- **Agents:** a write tool asks a person in manual and auto zones. The card shows the tool and its inputs. People never get "Always allow".
- **Tool jobs:** a job may call a write tool only in an auto zone (unchanged).
- **Second lock:** `<NAME>_WRITES` defaults to `off`. While off, every write returns "writes are off" and never reaches the network.
- **Sandbox:** `environment: sandbox` stays required, and the Connect form help says to use a test account.
- **Lethal trio:** Jira, ServiceNow and HubSpot read untrusted text and private data. With a write tool they now cover all three, so a project that adds one needs `allow_trio` and a decision record. That is on purpose.
- **Status:** every connector stays `draft` until Lau reviews it.

## Zones and autonomy

Touches `integrations/` (manual) and `wizard/server/gate.ts` (tooling, auto). No zone needs more access.

## Open questions

- [x] Irreversible tools now? No, reversible writes first (recommended answer).
- [x] Second lock per connector? Yes, `<NAME>_WRITES`, off by default (recommended answer).
