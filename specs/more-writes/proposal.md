# Proposal: write tools for the newer connectors

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-17
- **Status:** done (approved by Lau, 2026-12-17)

## Problem

The connectors from the last two rounds (Billy, Zendesk, QuickBooks, Xero, Shopify, Odoo, NetSuite, Uniconta) only read. The first seven connectors already have write tools behind an approval and a writes lock (ADR-0009). This brings the newer ones to the same level. Tracking issue: #1250.

## Existing work to reuse

| Project, standard or pattern | Link                                                                                                                        | What we reuse                                                               | Licence    |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ---------- |
| Our write tools and lock     | `integrations/_lib/write.mts`, `specs/connector-writes/`                                                                    | Table rows, `<NAME>_WRITES` off by default, input checks before the network | Apache-2.0 |
| Our gate                     | ADR-0009, `wizard/server/gate.ts`                                                                                           | Each write asks a person, in manual and auto zones                          | Apache-2.0 |
| Our write tests              | `test/connector-writes.test.ts`                                                                                             | Recorded request and answer per write                                       | Apache-2.0 |
| Vendor APIs                  | Billy v2, Zendesk Support, QuickBooks Accounting, Xero Accounting, Shopify GraphQL Admin, Odoo JSON-2, NetSuite REST record | One create call per tool                                                    | n/a        |

## Domain examples

None in `domain/` yet. Each connector's `feature-map.md` lists its writes and why each is `write`, not `irreversible`.

## Options

1. **Two reversible writes per connector, same lock (recommended).** Same rules as round one: new records, drafts and internal notes only. Nothing that books, sends, pays or emails a customer. One connector per pull request.
2. **Only the Danish ones (Billy) now.** Smaller, but leaves the rest uneven.
3. **Do nothing.** The newer connectors stay read only.

## Recommendation

Option 1.

| Connector  | Write tools                                                | Why it is reversible                                                    |
| ---------- | ---------------------------------------------------------- | ----------------------------------------------------------------------- |
| Billy      | `billy_create_contact`, `billy_create_draft_invoice`       | Drafts are not in the books; contacts can be deleted                    |
| Zendesk    | `zendesk_create_ticket`, `zendesk_add_internal_note`       | The note is private (`public: false`), so no email goes to the customer |
| QuickBooks | `quickbooks_create_customer`, `quickbooks_create_estimate` | Estimates do not post to the books; customers can be made inactive      |
| Xero       | `xero_create_contact`, `xero_create_draft_invoice`         | Status `DRAFT` only; contacts can be archived                           |
| Shopify    | `shopify_create_customer`, `shopify_create_draft_order`    | A draft order is not an order and charges nothing                       |
| Odoo       | `odoo_create_partner`, `odoo_create_draft_invoice`         | `account.move` stays in draft until someone confirms it                 |
| NetSuite   | `netsuite_create_customer`, `netsuite_create_estimate`     | Estimates are non-posting                                               |

Later: Uniconta. Its OData server has Insert calls, but the docs show no body, so we wait for a test company to record a real answer.

Token scopes grow where the system needs it (Xero `accounting.contacts accounting.invoices`; Shopify `write_customers`, `write_draft_orders` on the app). While `<NAME>_WRITES` is off, no tool writes.

## Also checked

- **Xero refresh sign-in:** done in #1231 and #1234 (refresh grant, rotated token saved). Nothing left.
- **QuickBooks production host:** not now. The connector is sandbox only by rule, and Intuit only gives production keys after an app review. We add a `QBO_HOST` setting when a company wants it.

## How approvals and sandbox rules apply

Unchanged from ADR-0009: each write asks a person, `<NAME>_WRITES` defaults to `off`, `environment: sandbox` stays, and every connector stays `draft` until Lau reviews it. Zendesk reads untrusted text and private data, so with a write it trips the lethal trio and needs `allow_trio`, like Jira.

## Zones and autonomy

Touches `integrations/` (manual) and `test/` (auto). No zone needs more access.

## Open questions

- [x] Go with option 1? Yes (Lau, 2026-12-17).
- [ ] QuickBooks production host later, not now? Recommended: later.
