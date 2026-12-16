# Dinero feature map

What an agent needs to know before working with Dinero. The system owner owns this file; agents add what they learn.

## What it is

Dinero (Visma) is accounting for small Danish firms. This connector is our own MCP server in `src/`. It calls only `api.dinero.dk`, for one organisation. Read tools send GET, and the two write tools send POST.

## Access

1. Use a test organisation. A new one gets a 30-day Pro trial; the API needs Pro or Total.
2. In Dinero, go to Integrations, see and create API keys, Personal integration. Ask for API credentials (client ID and secret; the secret is shown once). Then make an API key for the organisation.
3. In the Wizard Store, open this card's Connect form. Fill in the organisation number, the client ID, the client secret and the API key.

The Wizard swaps them for a one-hour token with `factory token oauth` each time the connector starts. It uses the password grant, the client in a Basic header, and scope `read write`. The connector never sees the keys. A personal integration works for one organisation only.

## Tools now

All read. Dinero allows 60 calls a minute; a 429 answer means wait a minute.

| Tool | API |
| --- | --- |
| `dinero_list_accounts` | `GET /v1/{org}/accounts/entry` |
| `dinero_list_contacts`, `dinero_list_products` | `/contacts`, `/products` |
| `dinero_list_invoices`, `dinero_get_invoice` | `/invoices`, `/invoices/{guid}` |
| `dinero_list_entries` | `/entries?fromDate=&toDate=` |

Write tools, off until `DINERO_WRITES` is `on` in the Connect form. A person approves each call.

| Tool | Class | API | Why this class |
| --- | --- | --- | --- |
| `dinero_create_contact` | write | `POST /v1/{org}/contacts` | The contact can be edited or deleted |
| `dinero_create_draft_invoice` | write | `POST /v1/{org}/invoices` | Drafts are not in the books yet |

Invoice lines need a revenue account number from `dinero_list_accounts`. Prices are without VAT.

## Tools later, already classified

| Tool | Class | Why |
| --- | --- | --- |
| Create or update a contact | write | Can be changed back |
| Book an invoice | irreversible | A booked invoice is a legal record; it can only be credited |
| Send an invoice by mail | irreversible | Mail cannot be called back |

## Things to know

- The token asks for `read write`, because the write tools need it. While `DINERO_WRITES` is off, no tool writes.
- Test answers in `test/answers.json` are shaped from Dinero's API docs, not recorded from a live organisation.
