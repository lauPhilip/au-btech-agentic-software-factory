# Odoo feature map

What an agent needs to know before working with Odoo. The system owner owns this file; agents add what they learn.

## What it is

Odoo is open-source ERP. This connector is our own MCP server in `src/`. It calls only the host in the Connect form, through the JSON-2 API (`/json/2/<model>/<method>`). Odoo reads over POST, so each tool builds its own body. Read tools only call `search_read`, `read` and `context_get`, which change nothing. The two write tools call `create`.

## Access

1. Use a test database on Odoo 19 or later. On odoo.com the API needs the Custom plan; a trial works. Odoo Community, run yourself, is free.
2. Make a user for the factory with read rights only, such as "Sales: User" without the right to confirm. For the write tools, give it "Invoicing: Billing" too, still without the right to post.
3. Sign in as that user. Go to My Profile, Account Security, New API Key. Pick a short duration; Odoo allows at most three months.
4. In the Wizard Store, open this card's Connect form. Fill in the host, the database if your server has more than one, and the API key.

The API key is a long-lived key. Set `rotate_by` in `connector.yaml` to its end date before a reviewer marks it reviewed.

## Tools now

All read. Lists take `domain`, `fields`, `limit` (20 if left out), `offset` and `order`. A domain is JSON, such as `[["is_company", "=", true]]`.

| Tool                    | Model                                                             |
| ----------------------- | ----------------------------------------------------------------- |
| `odoo_who_am_i`         | `res.users` `context_get`: tests the key                          |
| `odoo_list_partners`    | `res.partner` (contacts and companies)                            |
| `odoo_list_products`    | `product.product`                                                 |
| `odoo_list_sale_orders` | `sale.order` (needs the Sales app)                                |
| `odoo_list_invoices`    | `account.move` invoices, bills and credit notes (needs Invoicing) |
| `odoo_list_accounts`    | `account.account` (chart of accounts)                             |
| `odoo_read_record`      | `read` on one record of the models above                          |

Write tools, off until `ODOO_WRITES` is `on` in the Connect form. A person approves each call.

| Tool                        | Class | API                                                              | Why this class                                                         |
| --------------------------- | ----- | ---------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `odoo_create_partner`       | write | `POST /json/2/res.partner/create`                                | The contact can be edited or archived                                  |
| `odoo_create_draft_invoice` | write | `POST /json/2/account.move/create` with `move_type: out_invoice` | A new invoice stays in draft until someone posts it; it can be deleted |

Invoice lines need a product id from `odoo_list_products`. Tax comes from the product.

## Tools later, already classified

| Tool                  | Class        | Why                                                       |
| --------------------- | ------------ | --------------------------------------------------------- |
| Create a quotation    | write        | A draft can be cancelled                                  |
| Update a contact      | write        | Can be changed back                                       |
| Confirm a sales order | irreversible | Starts delivery and can reserve stock                     |
| Post an invoice       | irreversible | A posted invoice is in the books; it can only be credited |

## Things to know

- The XML-RPC and JSON-RPC APIs are removed in Odoo 20, so this connector only uses JSON-2.
- Test answers in `test/answers.json` are shaped from Odoo's JSON-2 docs, not recorded from a live database.
