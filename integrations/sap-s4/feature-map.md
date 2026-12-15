# SAP S/4HANA feature map

What an agent needs to know before working with SAP S/4HANA. The system owner owns this file; agents add what they learn.

## What it is

SAP S/4HANA is the ERP of many large companies. This connector is our own MCP server in `src/`. It reads SAP's standard OData APIs and sends only GET requests. It works with SAP's public sandbox, S/4HANA Cloud and on-premise S/4HANA or ECC with SAP Gateway.

Old ECC without Gateway speaks RFC, which needs SAP's own library and an SAP licence to download. That is out of scope.

## Access

**SAP's sandbox (free, read only, sample data):**

1. Sign in at api.sap.com and copy your API key from Settings.
2. In the Wizard Store, open this card's Connect form. Keep the host `sandbox.api.sap.com` and paste the API key.

**Your own test system:**

1. Ask the SAP team for a communication arrangement with the APIs below (scenarios such as SAP_COM_0008 for business partners), read only, on a test system.
2. In the Connect form, set the host to the system's API host, and fill in the communication user and password.

## Tools now

All read. List tools take `top` (default 20, at most 1000), `skip` and an OData `filter`, such as `BusinessPartnerCategory eq '2'`.

| Tool | Service and entity |
| --- | --- |
| `sap_list_business_partners`, `sap_get_business_partner` | `API_BUSINESS_PARTNER` / `A_BusinessPartner` (with addresses) |
| `sap_list_products` | `API_PRODUCT_SRV` / `A_Product` |
| `sap_list_sales_orders`, `sap_get_sales_order` | `API_SALES_ORDER_SRV` / `A_SalesOrder` (with items) |
| `sap_list_purchase_orders` | `API_PURCHASEORDER_PROCESS_SRV` / `A_PurchaseOrder` |
| `sap_list_journal_entry_items` | `API_JOURNALENTRYITEMBASIC_SRV` / `A_JournalEntryItemBasic` |

## Tools later, already classified

| Tool | Class | Why |
| --- | --- | --- |
| Create a sales order | write | Can be rejected or deleted before delivery, test system only |
| Change a business partner | write | Can be changed back |
| Post a journal entry | irreversible | Posted entries can only be reversed |
| Release a purchase order | irreversible | Goes to the supplier |

## Things to know

- Keys are quoted before they go in a path, so an id cannot change the request.
- A communication user's password is long-lived. Before this connector is marked reviewed, use an OAuth client or set `rotate_by`.
- Test answers in `test/answers.json` are shaped from SAP's API docs, not recorded from a live system.
