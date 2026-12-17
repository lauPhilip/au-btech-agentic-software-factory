# e-conomic feature map

What an agent needs to know before working with e-conomic. Domain experts own this file; agents add what they learn.

## What it is

e-conomic is a cloud accounting system used by many Danish companies. This connector is our own MCP server in `src/`. It calls only the REST API at `restapi.e-conomic.com`. Read tools send GET, and the two write tools send POST.

## Access

- Two tokens: an app secret token and an agreement grant token, set as `ECONOMIC_APP_SECRET_TOKEN` and `ECONOMIC_AGREEMENT_GRANT_TOKEN`.
- Use a sandbox or demo agreement, never the company's live books. Setting both tokens to `demo` gives e-conomic's read-only demo agreement.
- The server starts without tokens and says what is missing when a tool is called.

## Tools now

All read, so the agent may call them without asking.

| Tool | API |
| --- | --- |
| `economic_get_agreement` | `GET /self` |
| `economic_list_customers`, `economic_get_customer` | `GET /customers`, `/customers/{number}` |
| `economic_list_products`, `economic_get_product` | `GET /products`, `/products/{number}` |
| `economic_list_draft_invoices`, `economic_get_draft_invoice` | `GET /invoices/drafts`, `/invoices/drafts/{number}` |
| `economic_list_booked_invoices`, `economic_get_booked_invoice` | `GET /invoices/booked`, `/invoices/booked/{number}` |
| `economic_list_accounts`, `economic_list_journals`, `economic_list_suppliers` | `GET /accounts`, `/journals`, `/suppliers` |
| `economic_list_vat_accounts`, `economic_list_payment_terms`, `economic_list_accounting_years` | `GET /vat-accounts`, `/payment-terms`, `/accounting-years` |

List tools take `page` (from 0), `pageSize` (1 to 1000, default 20) and `filter`, such as `name$like:acme`.

Write tools, off until `ECONOMIC_WRITES` is `on` in the Connect form. A person approves each call.

| Tool | Class | API | Why this class |
| --- | --- | --- | --- |
| `economic_create_customer` | write | `POST /customers` | Customer records can be edited back |
| `economic_create_draft_invoice` | write | `POST /invoices/drafts` | Drafts are not in the books yet |

A draft invoice needs a layout number and payment terms from the agreement. VAT zone 1 is domestic. The demo agreement is read only, so test writes need a sandbox agreement.

## Tools later, already classified

Each gets its own issue and review before it is built.

| Tool | Class | Why |
| --- | --- | --- |
| Update a customer | write | Customer records can be edited back |
| Update or delete a draft invoice | write | Drafts are not in the books yet |
| Upload a voucher attachment | write | Can be replaced |
| Book a draft invoice | irreversible | A booked invoice is a legal record; it can only be credited, never deleted |
| Delete a voucher attachment | irreversible | Cannot be restored |
| Book journal entries | irreversible | Booked entries stay in the books |
| Raw API passthrough | deny | Would skip every class above |

## Known quirks

- Product numbers with special characters use e-conomic's own URL scheme: `/` becomes `_6_`, space `_9_`, `_` itself `_8_`. The connector does this for you. (2026-12-10, from the REST docs)
- List answers drop e-conomic's large `metaData` block and keep `items` and `pagination`. (2026-12-10)

## Who to ask

The connector owner in `connector.yaml`.
