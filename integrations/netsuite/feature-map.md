# NetSuite feature map

What an agent needs to know before working with NetSuite. The system owner owns this file; agents add what they learn.

## What it is

NetSuite (Oracle) is cloud ERP. This connector is our own MCP server in `src/`. It calls only your account's `suitetalk.api.netsuite.com` host. It reads records with GET, and runs SuiteQL selects over POST. The two write tools send POST to the record API. A query must start with SELECT; SuiteQL cannot change data.

## Access

NetSuite has no free account. Use a sandbox, or a SuiteCloud developer account if you are a partner.

1. In the sandbox, turn on REST Web Services and OAuth 2.0 under Setup, Company, Enable Features, SuiteCloud.
2. Make a role with view rights only on the records the agent needs. Add "REST Web Services" and "Log in using OAuth 2.0 Access Tokens". Give the role to a user for the factory.
3. Make an integration record. Turn on Client Credentials (M2M) Grant and the REST web services scope. Note the client ID.
4. Make a key pair, for example with `openssl req -new -x509 -newkey rsa:3072 -nodes -days 365 -keyout key.pem -out cert.pem`.
5. Under Setup, Integration, OAuth 2.0 Client Credentials (M2M) Setup, upload `cert.pem` for that user, role and integration. Note the certificate ID.
6. In the Wizard Store, open this card's Connect form. Fill in the account ID, the certificate ID, the client ID and the text of `key.pem`.

Each time the connector starts, the Wizard signs a five-minute JWT with the key (PS256). `factory token oauth` swaps it for a 60-minute token. The connector never sees the key. The certificate expires, at most two years after upload; make a new one before then.

## Tools now

All read. Lists take `limit` (20 if left out), `offset` and a record filter `q`, such as `companyName START_WITH "Adatum"`. Lists return ids only; get a record for its fields, or use `netsuite_query` to search with fields.

| Tool                                                   | API                                          |
| ------------------------------------------------------ | -------------------------------------------- |
| `netsuite_list_customers`, `netsuite_list_vendors`     | `GET /record/v1/customer`, `/vendor`         |
| `netsuite_list_items`                                  | `/record/v1/inventoryItem`                   |
| `netsuite_list_sales_orders`, `netsuite_list_invoices` | `/record/v1/salesOrder`, `/invoice`          |
| `netsuite_get_record`                                  | `/record/v1/{type}/{id}` for the types above |
| `netsuite_query`                                       | `POST /query/v1/suiteql` with a SELECT       |

Write tools, off until `NETSUITE_WRITES` is `on` in the Connect form. A person approves each call. The role needs create rights on customers and estimates.

| Tool                       | Class | API                        | Why this class                               |
| -------------------------- | ----- | -------------------------- | -------------------------------------------- |
| `netsuite_create_customer` | write | `POST /record/v1/customer` | The customer can be edited or made inactive  |
| `netsuite_create_estimate` | write | `POST /record/v1/estimate` | Estimates are non-posting and can be deleted |

NetSuite answers a new record with 204 and its URL; the tools give back its id. OneWorld accounts need a subsidiary id for a new customer.

## Tools later, already classified

| Tool                                     | Class        | Why                                           |
| ---------------------------------------- | ------------ | --------------------------------------------- |
| Create a vendor                          | write        | Can be made inactive again                    |
| Create a sales order as pending approval | write        | Nothing ships until someone approves it       |
| Approve a sales order                    | irreversible | Starts fulfilment                             |
| Create an invoice or post a journal      | irreversible | Posted to the ledger; it can only be reversed |

## Things to know

- SuiteQL runs with the role's rights. A view-only role keeps it read only on its own.
- NetSuite allows few calls at once (often 5 for a sandbox). A 429 answer means wait and try again.
- Test answers in `test/answers.json` are shaped from Oracle's REST web services docs, not recorded from a live account.
