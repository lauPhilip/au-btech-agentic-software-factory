# Dinero feature map

What an agent needs to know before working with Dinero. The system owner owns this file; agents add what they learn.

## What it is

Dinero (Visma) is accounting for small Danish firms. This connector is our own MCP server in `src/`. It calls only `api.dinero.dk`, for one organisation, and sends only GET requests.

## Access

1. Use a test organisation. A new one gets a 30-day Pro trial; the API needs Pro or Total.
2. In Dinero, go to Integrations, see and create API keys, Personal integration. Ask for API credentials (client ID and secret; the secret is shown once). Then make an API key for the organisation.
3. In the Wizard Store, open this card's Connect form. Fill in the organisation number, the client ID, the client secret and the API key.

The Wizard swaps them for a one-hour token with `factory token oauth` each time the connector starts. It uses the password grant, the client in a Basic header, and scope `read`. The connector never sees the keys. A personal integration works for one organisation only.

## Tools now

All read. Dinero allows 60 calls a minute; a 429 answer means wait a minute.

| Tool | API |
| --- | --- |
| `dinero_list_accounts` | `GET /v1/{org}/accounts/entry` |
| `dinero_list_contacts`, `dinero_list_products` | `/contacts`, `/products` |
| `dinero_list_invoices`, `dinero_get_invoice` | `/invoices`, `/invoices/{guid}` |
| `dinero_list_entries` | `/entries?fromDate=&toDate=` |

## Tools later, already classified

| Tool | Class | Why |
| --- | --- | --- |
| Create a draft invoice | write | Drafts are not in the books yet |
| Create or update a contact | write | Can be changed back |
| Book an invoice | irreversible | A booked invoice is a legal record; it can only be credited |
| Send an invoice by mail | irreversible | Mail cannot be called back |

## Things to know

- If Dinero refuses scope `read`, the owner may need to allow `read write` for the integration. The tools stay read only either way.
- Test answers in `test/answers.json` are shaped from Dinero's API docs, not recorded from a live organisation.
