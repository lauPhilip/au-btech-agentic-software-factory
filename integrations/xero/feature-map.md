# Xero feature map

What an agent needs to know before working with Xero. The system owner owns this file; agents add what they learn.

## What it is

Xero is accounting for small firms. This connector is our own MCP server in `src/`. It calls only `api.xero.com`, for one organisation. Read tools send GET, and the two write tools send POST.

## Access

There are two ways in. Both give the connector read scopes only.

**Free: sign in with the browser once.** This works on Xero's free developer plan.

1. On developer.xero.com, make a **Web app**. Set its redirect URI to `http://localhost:47621/callback`.
2. In the Wizard Store, open this card's Connect form. Fill in the client ID and the client secret, then Save.
3. Click **Sign in with the browser**. Log in to Xero, pick the demo company or a test organisation, and allow access.

The Wizard saves the refresh token encrypted on this PC. When the connector starts, the Wizard swaps it for a 30-minute token. It saves the new refresh token Xero sends back. A refresh token that is not used for 60 days stops working; then sign in again.

After a browser sign-in, Xero wants the organisation in a `xero-tenant-id` header. The connector asks `GET /connections` once and uses the first organisation. If you connected several, put the one you want under Organisation ID.

**Paid: client credentials.** This needs a single organisation app on the Maker plan or higher, or an old custom connection. Xero no longer sells new ones.

1. Connect the app to a test organisation and give it the read scopes listed in `connector.yaml`.
2. Fill in the client ID and the client secret. Leave the refresh token blank.

The Wizard then swaps the ID and secret for a 30-minute token each time the connector starts. No organisation header is needed.

Either way, the connector never sees the secret or the refresh token. Apps made before 2 March 2026 may still have the broad `accounting.transactions.read` scope. Then use it in place of the invoices, payments and bank transactions scopes.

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

Write tools, off until `XERO_WRITES` is `on` in the Connect form. A person approves each call.

| Tool                        | Class | API                                   | Why this class                                 |
| --------------------------- | ----- | ------------------------------------- | ---------------------------------------------- |
| `xero_create_contact`       | write | `POST /Contacts`                      | The contact can be edited or archived          |
| `xero_create_draft_invoice` | write | `POST /Invoices` with `Status: DRAFT` | Drafts are not in the books and can be deleted |

Invoice lines need a revenue account code from `xero_list_accounts`. Prices are without tax. The token now asks for `accounting.contacts` and `accounting.invoices` (read and write); with writes off, no tool writes. After this change, sign in with the browser again so the saved token gets the new scopes.

## Tools later, already classified

| Tool               | Class        | Why                                                                    |
| ------------------ | ------------ | ---------------------------------------------------------------------- |
| Update a contact   | write        | Can be changed back                                                    |
| Approve an invoice | irreversible | An approved invoice is in the books; it can only be voided or credited |
| Email an invoice   | irreversible | Mail cannot be called back                                             |

## Things to know

- Journals need a paid plan and their own scope, so they are left out.
- Test answers in `test/answers.json` are shaped from Xero's API docs, not recorded from a live organisation.
