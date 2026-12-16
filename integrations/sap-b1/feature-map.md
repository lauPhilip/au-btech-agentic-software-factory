# SAP Business One feature map

What an agent needs to know before working with SAP Business One. The system owner owns this file; agents add what they learn.

## What it is

SAP Business One is an ERP for small and mid-sized firms, common in Denmark. This connector is our own MCP server in `src/`. It reads the Service Layer (OData, `/b1s/v2`) on the company's own server and sends only GET requests, plus the login.

## Access

1. Use a test company database, such as a copy of production or the demo company. SAP has no public sandbox for Business One.
2. Ask the B1 admin for a user with read-only authorisations on business partners, items and documents.
3. In the Wizard Store, open this card's Connect form. Fill in the Service Layer host, the port (50000 by default), the company database, the user and the password.

The connector logs in once (`POST /Login`) and keeps the `B1SESSION` cookie. It logs in again when the session runs out (30 minutes by default). The password is long-lived: rotate it, and set `rotate_by` in `connector.yaml` before the connector is marked reviewed.

The host proxy only lets the connector reach its own host. If the Service Layer uses a certificate from the company's own CA, set `NODE_EXTRA_CA_CERTS` for the Wizard.

## Tools now

All read. List tools take `top` (default 20, at most 1000), `skip` and an OData `filter`, such as `CardType eq 'cCustomer'`.

| Tool | Service Layer |
| --- | --- |
| `b1_list_business_partners`, `b1_get_business_partner` | `BusinessPartners`, `BusinessPartners('{code}')` |
| `b1_list_items` | `Items` |
| `b1_list_orders`, `b1_list_invoices`, `b1_list_purchase_orders` | `Orders`, `Invoices`, `PurchaseOrders` |

## Tools later, already classified

| Tool | Class | Why |
| --- | --- | --- |
| Add a draft document | write | Drafts can be deleted |
| Update a business partner | write | Can be changed back |
| Add an invoice | irreversible | Posts to the books; can only be cancelled with a credit memo |
| Close or cancel a document | irreversible | Cannot be reopened |

## Things to know

- Test answers in `test/answers.json` are shaped from SAP's Service Layer docs, not recorded from a live server.
