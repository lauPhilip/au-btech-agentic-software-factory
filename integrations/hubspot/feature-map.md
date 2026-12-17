# HubSpot feature map

What an agent needs to know before working with HubSpot. The system owner owns this file; agents add what they learn.

## What it is

HubSpot is a CRM and marketing system. This connector is our own MCP server in `src/`. It calls only the CRM API v3 at `api.hubapi.com`. Read tools send GET, and the two write tools send POST or PATCH.

## Access

1. Use a free developer test account, never the company's live portal.
2. In HubSpot, go to Settings, Integrations, Service Keys. Make a key with only these scopes: `crm.objects.contacts.read`, `crm.objects.companies.read`, `crm.objects.deals.read`, `tickets`, `crm.schemas.contacts.read` and the other schema read scopes you need. For the write tools, also add `crm.objects.contacts.write` and `crm.objects.deals.write`.
3. In the Wizard Store, open this card's Connect form and paste the service key.

New legacy private apps can no longer be made (since 26 October 2026), so this connector uses a service key. A service key does not expire by itself. Rotate it, and set `rotate_by` in `connector.yaml` before the connector is marked reviewed.

## Tools now

All read. List tools take `limit` (default 20, at most 100), `after` (the cursor from the last page) and `properties`.

| Tool | API |
| --- | --- |
| `hubspot_list_contacts`, `_companies`, `_deals`, `_tickets` | `GET /crm/v3/objects/{type}` |
| `hubspot_get_object` | `GET /crm/v3/objects/{type}/{id}` |
| `hubspot_list_properties` | `GET /crm/v3/properties/{type}` |

Write tools, off until `HUBSPOT_WRITES` is `on` in the Connect form. A person approves each call.

| Tool | Class | API | Why this class |
| --- | --- | --- | --- |
| `hubspot_create_contact` | write | `POST /crm/v3/objects/contacts` | The contact can be edited or deleted |
| `hubspot_update_deal_stage` | write | `PATCH /crm/v3/objects/deals/{id}` with `dealstage` | The deal can be moved back |

A stage is its internal id, not its label. Workflows in the portal may react to a new contact or a stage change, so use a test account.

Tickets hold text people wrote, so they are tagged as outside content.

## Tools later, already classified

| Tool | Class | Why |
| --- | --- | --- |
| Add a note to a record | write | Can be deleted |
| Send a marketing email | irreversible | Mail cannot be called back |
| Delete or merge records | deny | Not for agents |

## Things to know

- Test answers in `test/answers.json` are shaped from HubSpot's API docs, not recorded from a live account.
- With write tools, HubSpot alone makes the lethal trio. A project that adds it needs `allow_trio` and a decision record.
