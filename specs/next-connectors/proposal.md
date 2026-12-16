# Proposal: Next five business connectors

- **Author:** Claude (agent)
- **Accountable human:** @lauPhilip
- **Date:** 2026-12-16
- **Status:** built (2026-12-16 night). All five new connectors are drafts until a person reviews each one.

## Problem

Round one gave agents read access to ten systems (#911). Tracking issue #1106. The next five in line are NetSuite, Odoo, Uniconta, Xero and Shopify. Three of them (Odoo, Shopify, NetSuite's SuiteQL) only read through POST, and NetSuite signs in with a signed token, not a secret. Our shared code does neither yet.

## Fit with intent

- **Verdict:** fits. Same goal and bet as round one: agents in brownfield firms need read access to the systems of record, and data goes straight from the PC to the company's system.
- **Says no to:** hosted connector services, and paid plans as the only way to test. Where a vendor has no free path (Xero), we say so.
- **Cheapest test:** Uniconta and Odoo against a trial company.

## Kill criteria

Same as round one: if by 2027-03-01 no adopter has connected one of the fifteen to a test system, stop here.

## Existing work to reuse

| Project, standard or pattern     | Link                                                                                      | What we would reuse                                                  | Licence    |
| -------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ---------- |
| Round one connectors             | `specs/top-connectors/`, `integrations/_lib/`                                             | Tool tables, `factory token oauth`, Connect form, answers.json tests | Apache-2.0 |
| OAuth 2.0 JWT client assertion   | RFC 7523                                                                                  | NetSuite sign-in                                                     |            |
| NetSuite REST web services       | https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_162755359851.html   | Client credentials with a signed JWT, record API, SuiteQL            |            |
| Odoo JSON-2 API                  | https://www.odoo.com/documentation/19.0/developer/reference/external_api.html             | `POST /json/2/<model>/search_read` with an API key                   |            |
| Uniconta OData                   | https://support.uniconta.com/hc/en-us/articles/28548869691421-OData-filter-function       | `odata.uniconta.com`, our OData helpers                              |            |
| Xero client credentials          | https://developer.xero.com/faq/custom-integration                                         | 30-minute tokens, no tenant header                                   |            |
| Shopify client credentials grant | https://shopify.dev/docs/apps/build/authentication-authorization/client-credentials-grant | Token from a Dev Dashboard app, GraphQL Admin API                    |            |

## Domain examples

None. Read only, like round one.

## Options

1. **Same pattern, plus two small shared changes (chosen):** read tools may POST a body the tool fixes (a GraphQL query, a SuiteQL select, an Odoo `search_read`), and `factory token oauth` learns the JWT client assertion. Low cost, low risk.
2. **GET only:** skip Odoo and Shopify, and drop SuiteQL. Cheaper, but Odoo and Shopify have no read API over GET (Shopify's REST API is legacy).
3. **Do nothing:** adopters build these five themselves.

## Recommendation

Option 1. A POST is only allowed for a tool under `read`, and the tool builds the whole body: the agent fills in values, never a query or a method name. SuiteQL must start with SELECT.

| System   | Sign-in                                        | Key life                      | Free test system                                                              |
| -------- | ---------------------------------------------- | ----------------------------- | ----------------------------------------------------------------------------- |
| Uniconta | User name and password (Basic)                 | Long: `rotate_by`             | Trial company                                                                 |
| Odoo     | API key (bearer)                               | At most 3 months: `rotate_by` | Odoo 19 trial or Community                                                    |
| Xero     | Client credentials, 30-minute token            | Short                         | None free: client credentials need the Maker plan or an old custom connection |
| Shopify  | Client credentials, token capped to 60 minutes | Short                         | Dev store                                                                     |
| NetSuite | JWT client assertion (PS256), 60-minute token  | Short; certificate expires    | None free: a sandbox or a SuiteCloud developer account                        |

## Zones and autonomy

`integrations` (manual) and `checks` (for `factory token oauth`). Tests use answers shaped from vendor docs and never call a real system.

## Open questions

Answered with the recommended options (Lau said to go ahead overnight):

- [x] Allow POST for fixed read queries: yes, as above.
- [x] Xero on client credentials only, no browser sign-in yet: yes. A refresh-token sign-in is a later change.
- [x] Uniconta, not Billy, in this round: yes. Billy stays next in line.
- [x] NetSuite record API plus SuiteQL (SELECT only): yes.
