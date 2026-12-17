# QuickBooks Online feature map

What an agent needs to know before working with QuickBooks Online. The system owner owns this file; agents add what they learn.

## What it is

QuickBooks Online is accounting for small firms, mostly in the US, UK, Canada and Australia. This connector is our own MCP server in `src/`. It calls only the sandbox host `sandbox-quickbooks.api.intuit.com`, for one company. Read tools send GET, and the two write tools send POST.

## Access

QuickBooks only lets an app in after a person approves it in a browser. The developer account and sandbox companies are free.

1. On developer.intuit.com, make an app with the `com.intuit.quickbooks.accounting` scope. A sandbox company comes with your account.
2. Under Keys and credentials (Development), add the redirect URI `http://localhost:47622/callback`.
3. In the Wizard Store, open this card's Connect form. Fill in the client ID and the client secret, then Save.
4. Click **Sign in with the browser**. Log in, pick the sandbox company and allow access.

The Wizard saves the refresh token encrypted on this PC, and the company ID from the redirect. When the connector starts, the Wizard swaps the refresh token for a 60-minute token. Intuit sends a new refresh token now and then; the Wizard saves it. An old one stops working once a new one is used.

QuickBooks has no read-only scope. The connector only reads, but the token could write. So use a sandbox company only.

## Tools now

All read. Lists use the query endpoint with a fixed entity. They take `where` (a filter such as `Balance > '0'`), `startPosition` (from 1) and `maxResults` (100 if left out, at most 1000). Every call sends `minorversion=75`.

| Tool                                                   | API                                      |
| ------------------------------------------------------ | ---------------------------------------- |
| `quickbooks_get_company_info`                          | `GET /companyinfo/{realmId}`             |
| `quickbooks_list_accounts`                             | `SELECT * FROM Account`                  |
| `quickbooks_list_customers`, `quickbooks_list_vendors` | `SELECT * FROM Customer`, `Vendor`       |
| `quickbooks_list_items`                                | `SELECT * FROM Item`                     |
| `quickbooks_list_invoices`, `quickbooks_get_invoice`   | `SELECT * FROM Invoice`, `/invoice/{id}` |
| `quickbooks_list_bills`                                | `SELECT * FROM Bill`                     |
| `quickbooks_list_payments`                             | `SELECT * FROM Payment`                  |

Write tools, off until `QBO_WRITES` is `on` in the Connect form. A person approves each call.

| Tool                         | Class | API              | Why this class                                        |
| ---------------------------- | ----- | ---------------- | ----------------------------------------------------- |
| `quickbooks_create_customer` | write | `POST /customer` | The customer can be edited or made inactive           |
| `quickbooks_create_estimate` | write | `POST /estimate` | Estimates do not post to the books and can be deleted |

Estimate lines need an item id from `quickbooks_list_items`. Each line's amount is quantity times price; QuickBooks adds tax by the company's settings.

## Tools later, already classified

| Tool                     | Class        | Why                                                         |
| ------------------------ | ------------ | ----------------------------------------------------------- |
| Update a customer        | write        | Can be changed back                                         |
| Create an invoice        | irreversible | An invoice is in the books; it can only be voided           |
| Send an invoice by email | irreversible | Mail cannot be called back                                  |
| Use a production company | irreversible | Real books; needs production keys and an https redirect URI |

## Things to know

- Minor versions below 75 were turned off in August 2025.
- Reports (profit and loss, balance sheet) are left out for now.
- Test answers in `test/answers.json` are shaped from Intuit's API docs, not recorded from a live company.
