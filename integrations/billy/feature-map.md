# Billy feature map

What an agent needs to know before working with Billy. The system owner owns this file; agents add what they learn.

## What it is

Billy is accounting for small Danish firms. This connector is our own MCP server in `src/`. It calls only `api.billysbilling.com`, for the one company its token belongs to. Read tools send GET, and the two write tools send POST.

## Access

1. Use a test company. A new Billy company gets a free trial.
2. In Billy, go to Settings, Access tokens. Click Create access token, name it "factory" and save. Show the token with the magnifier icon.
3. In the Wizard Store, open this card's Connect form. Fill in the access token.

A Billy token does not expire and can do what its company's owner can. Keep it to a test company, and set `rotate_by` in `connector.yaml` before a reviewer marks it reviewed.

## Tools now

All read. Lists take `page` (from 1) and `pageSize` (20 if left out, at most 1000).

| Tool                                         | API                                 |
| -------------------------------------------- | ----------------------------------- |
| `billy_get_organization`                     | `GET /v2/organization`              |
| `billy_list_accounts`                        | `/v2/accounts` (chart of accounts)  |
| `billy_list_contacts`, `billy_list_products` | `/v2/contacts`, `/v2/products`      |
| `billy_list_invoices`, `billy_get_invoice`   | `/v2/invoices`, `/v2/invoices/{id}` |
| `billy_list_bills`                           | `/v2/bills`                         |
| `billy_list_postings`                        | `/v2/postings`                      |

Write tools, off until `BILLY_WRITES` is `on` in the Connect form. A person approves each call.

| Tool                         | Class | API                                     | Why this class                        |
| ---------------------------- | ----- | --------------------------------------- | ------------------------------------- |
| `billy_create_contact`       | write | `POST /v2/contacts`                     | The customer can be edited or deleted |
| `billy_create_draft_invoice` | write | `POST /v2/invoices` with `state: draft` | Drafts are not in the books yet       |

Both need the company id from `billy_get_organization`. Invoice lines need a product id from `billy_list_products`. Prices follow the company's tax mode (with or without VAT).

## Tools later, already classified

| Tool                    | Class        | Why                                                          |
| ----------------------- | ------------ | ------------------------------------------------------------ |
| Update a contact        | write        | Can be changed back                                          |
| Approve an invoice      | irreversible | An approved invoice is in the books; it can only be credited |
| Send an invoice by mail | irreversible | Mail cannot be called back                                   |

## Things to know

- Billy and Dinero are both Danish; Billy is now part of Ageras.
- Test answers in `test/answers.json` are shaped from Billy's API docs, not recorded from a live company.
