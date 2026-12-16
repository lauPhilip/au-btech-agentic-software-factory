# Xero feature map

What an agent needs to know before working with Xero. The system owner owns this file; agents add what they learn.

## What it is

Xero is accounting for small firms. This connector is our own MCP server in `src/`. It calls only `api.xero.com`, for one organisation, and sends only GET requests.

## Access

Xero has no free way to sign in without a person. The connector needs an app that uses client credentials:

- a single organisation app on Xero's Maker plan or higher, or
- a custom connection you already have. Xero no longer sells new ones.

1. On developer.xero.com, open your app and connect it to the demo company or a test organisation.
2. Give it read scopes only: `accounting.settings.read`, `accounting.contacts.read`, `accounting.invoices.read`, `accounting.payments.read` and `accounting.banktransactions.read`.
3. In the Wizard Store, open this card's Connect form. Fill in the client ID and the client secret.

The Wizard swaps them for a 30-minute token with `factory token oauth` each time the connector starts. The connector never sees the secret. One app reaches one organisation, so no tenant header is needed.

Apps made before 2 March 2026 may still have the broad `accounting.transactions.read` scope. Then change the scope list in `connector.yaml` to use it in place of the invoices, payments and bank transactions scopes.

## Tools now

All read. Xero allows 60 calls a minute and 5,000 a day. Lists take `page` (from 1), `pageSize` (20 if left out) and a Xero `where` filter, such as `Status=="AUTHORISED"`.

| Tool                                     | API                             |
| ---------------------------------------- | ------------------------------- |
| `xero_get_organisation`                  | `GET /Organisation`             |
| `xero_list_accounts`                     | `/Accounts` (chart of accounts) |
| `xero_list_contacts`                     | `/Contacts`                     |
| `xero_list_invoices`, `xero_get_invoice` | `/Invoices`, `/Invoices/{id}`   |
| `xero_list_payments`                     | `/Payments`                     |
| `xero_list_bank_transactions`            | `/BankTransactions`             |

## Tools later, already classified

| Tool                       | Class        | Why                                                                    |
| -------------------------- | ------------ | ---------------------------------------------------------------------- |
| Create a draft invoice     | write        | Drafts can be deleted                                                  |
| Create or update a contact | write        | Can be changed back                                                    |
| Approve an invoice         | irreversible | An approved invoice is in the books; it can only be voided or credited |
| Email an invoice           | irreversible | Mail cannot be called back                                             |

## Things to know

- Journals need a paid plan and their own scope, so they are left out.
- Test answers in `test/answers.json` are shaped from Xero's API docs, not recorded from a live organisation.
