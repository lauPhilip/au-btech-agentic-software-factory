# Business Central feature map

What an agent needs to know before working with Business Central. The system owner owns this file; agents add what they learn.

## What it is

Microsoft Dynamics 365 Business Central is an ERP for small and mid-sized companies. This connector is our own MCP server in `src/`. It calls only API v2.0 at `api.businesscentral.dynamics.com`. Read tools send GET, and the two write tools send POST.

## Access

1. Use a sandbox environment. A 30-day trial comes with one.
2. In the Entra admin center, register an app. Under API permissions add Dynamics 365 Business Central, application permission `API.ReadWrite.All`, and grant admin consent. There is no read-only permission, so step 3 and the tool list set what it can do.
3. In Business Central, open **Microsoft Entra applications** and add the app's client ID. Set it to Enabled. Give it the `D365 READ` permission set, or a custom read-only set. For the write tools, add a custom set that can insert customers and sales invoices, and nothing that posts. Never `SUPER`.
4. In the Wizard Store, open this card's Connect form. Fill in the tenant ID, the environment name, the client ID and a client secret.

The Wizard mints a token of at most 60 minutes with `factory token oauth` each time the connector starts. The connector gets the token, the tenant and the environment, never the secret.

## Tools now

All read. Every tool but `bc_list_companies` needs `company`, the id from `bc_list_companies`. List tools take `top` (default 20, at most 1000), `skip` and an OData `filter`, such as `displayName eq 'Contoso'`.

| Tool | API |
| --- | --- |
| `bc_list_companies` | `GET /companies` |
| `bc_list_customers`, `bc_get_customer` | `/companies({id})/customers`, `/customers({id})` |
| `bc_list_vendors`, `bc_list_items` | `/vendors`, `/items` |
| `bc_list_sales_orders`, `bc_list_sales_invoices`, `bc_list_purchase_invoices` | `/salesOrders`, `/salesInvoices`, `/purchaseInvoices` |
| `bc_list_accounts`, `bc_list_general_ledger_entries` | `/accounts`, `/generalLedgerEntries` |

Write tools, off until `BC_WRITES` is `on` in the Connect form. A person approves each call.

| Tool | Class | API | Why this class |
| --- | --- | --- | --- |
| `bc_create_customer` | write | `POST /companies({id})/customers` | The customer can be edited or deleted |
| `bc_create_sales_invoice` | write | `POST /companies({id})/salesInvoices` with `salesInvoiceLines` | A draft invoice is not posted, so it can be changed or deleted |

The invoice and its lines go in one call (deep insert). Lines are items; the item's own price is used unless `price` is given.

## Tools later, already classified

| Tool | Class | Why |
| --- | --- | --- |
| Create a sales quote | write | Quotes can be changed or deleted |
| Update a customer or item | write | Can be changed back |
| Post a sales invoice | irreversible | A posted invoice is a legal record; it can only be credited |
| Post a journal | irreversible | Posted entries cannot be deleted |

## Things to know

- Ids are GUIDs. The connector refuses anything else, so an id can never change the path.
- Answers come in pages. `more: true` means there is a next page; ask again with a higher `skip`.
- Test answers in `test/answers.json` are shaped from Microsoft's API docs, not recorded from a live system.
