# Uniconta feature map

What an agent needs to know before working with Uniconta. The system owner owns this file; agents add what they learn.

## What it is

Uniconta is ERP and accounting, mostly used by Danish firms. This connector is our own MCP server in `src/`. It calls only `odata.uniconta.com`, for one company, and sends only GET requests.

## Access

1. Use a test company. Ask your Uniconta partner for one, or copy your company into a test company.
2. Make a user for the factory with read rights in that company only. Your company may need the Integration package for API access.
3. In the Wizard Store, open this card's Connect form. Fill in the company ID, the user name and the password.

The connector signs in with Basic auth on every call. The password is a long-lived key, so give the user as few rights as you can. Set `rotate_by` in `connector.yaml` before a reviewer marks it reviewed.

## Tools now

All read. Each list takes `top` (20 if left out), `skip` and an OData `filter`, such as `Account eq '1000'` or `Date ge datetime'2026-01-01T00:00:00'`.

| Tool                                               | Endpoint                          |
| -------------------------------------------------- | --------------------------------- |
| `uniconta_list_endpoints`                          | The company's endpoint list       |
| `uniconta_list_debtors`, `uniconta_list_creditors` | `DebtorClient`, `CreditorClient`  |
| `uniconta_list_items`                              | `InvItemClient`                   |
| `uniconta_list_sales_orders`                       | `DebtorOrderClient`               |
| `uniconta_list_debtor_transactions`                | `DebtorTransClient`               |
| `uniconta_list_postings`                           | `GLTransClient` (ledger postings) |

## Tools later, already classified

| Tool                      | Class        | Why                                                        |
| ------------------------- | ------------ | ---------------------------------------------------------- |
| Create a sales order      | write        | An order can be changed or deleted before it is invoiced   |
| Create or update a debtor | write        | Can be changed back                                        |
| Post a journal            | irreversible | Posted entries are in the books; they can only be reversed |
| Invoice an order          | irreversible | An invoice is a legal record                               |

## Things to know

- Transaction endpoints (`DebtorTransClient`, `GLTransClient`) only support simple filters. Filter on a date range to keep answers small.
- Custom fields need the `User` endpoints, such as `DebtorClientUser`. Ask for a tool if you need one.
- Test answers in `test/answers.json` are shaped from Uniconta's OData docs, not recorded from a live company.
