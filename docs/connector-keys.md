# Where to get your keys

Each connector below is our own code in `integrations/`, read only. You bring the keys for a test or sandbox account. Type them into the connector's **Connect** form in the Wizard Store. Keys are encrypted on your PC and never go in the repo. Then click **Test connection**. See [Connectors](connectors.md) for how this works.

Use a test system every time. Production keys never enter the factory.

| System              | What you make                                               | Where                                                                       | Free test system                                            | Setup                                                          |
| ------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------- |
| Business Central    | Entra app with a client secret, added in Business Central   | Entra admin center, then "Microsoft Entra applications" in Business Central | 30-day trial with a sandbox                                 | [feature map](../integrations/business-central/feature-map.md) |
| Salesforce          | External client app with the client credentials flow        | Setup, External Client App Manager                                          | Developer Edition, free                                     | [feature map](../integrations/salesforce/feature-map.md)       |
| HubSpot             | Service key with read scopes                                | Settings, Integrations, Service Keys                                        | Developer test account, free                                | [feature map](../integrations/hubspot/feature-map.md)          |
| ServiceNow          | OAuth client for the client credentials grant               | System OAuth, Application Registry                                          | Personal developer instance, free                           | [feature map](../integrations/servicenow/feature-map.md)       |
| Jira and Confluence | API token for a bot user                                    | id.atlassian.com, Security, API tokens                                      | Free plan, up to 10 users                                   | [feature map](../integrations/jira/feature-map.md)             |
| SAP S/4HANA         | API key, or a communication user on your system             | api.sap.com, Settings; or your SAP team                                     | SAP's sandbox, free, read only                              | [feature map](../integrations/sap-s4/feature-map.md)           |
| SharePoint          | Entra app with `Sites.Selected`, granted one site           | Entra admin center, then a site grant by an admin                           | A test site in your tenant                                  | [feature map](../integrations/sharepoint/feature-map.md)       |
| Dinero              | Personal integration and an API key                         | Dinero, Integrations, API keys                                              | 30-day Pro trial                                            | [feature map](../integrations/dinero/feature-map.md)           |
| SAP Business One    | A read-only user on a test company                          | Your B1 admin                                                               | None; use a test company                                    | [feature map](../integrations/sap-b1/feature-map.md)           |
| Uniconta            | A user with read rights in one company                      | Uniconta, Users; your Uniconta partner                                      | A test company                                              | [feature map](../integrations/uniconta/feature-map.md)         |
| Xero                | App with client credentials and read scopes                 | developer.xero.com, My Apps                                                 | None free: needs the Maker plan or an old custom connection | [feature map](../integrations/xero/feature-map.md)             |
| Odoo                | API key for a read-only user, Odoo 19 or later              | Odoo, My Profile, Account Security                                          | Odoo Community, or a trial on the Custom plan               | [feature map](../integrations/odoo/feature-map.md)             |
| Shopify             | Dev Dashboard app with read scopes, installed on your store | Shopify Dev Dashboard                                                       | Dev store, free                                             | [feature map](../integrations/shopify/feature-map.md)          |
| NetSuite            | Integration record with M2M grant, and a certificate        | Setup, Integration, in your sandbox                                         | None free: a sandbox or a developer account                 | [feature map](../integrations/netsuite/feature-map.md)         |
| Billy               | Access token for one company                                | Billy, Settings, Access tokens                                              | Free trial company                                          | [feature map](../integrations/billy/feature-map.md)            |
| Zendesk             | OAuth client for the client credentials grant               | Admin Center, APIs, OAuth clients                                           | 14-day trial or a sandbox                                   | [feature map](../integrations/zendesk/feature-map.md)          |
| e-conomic           | App secret token and agreement grant token                  | e-conomic developer portal                                                  | Demo agreement, free                                        | [feature map](../integrations/economic/feature-map.md)         |

## Short tokens or long keys

- **Short tokens:** Business Central, Salesforce, ServiceNow, SharePoint, Dinero, Xero, Shopify, Zendesk and NetSuite. The Wizard swaps your client secret for a token that lives at most 60 minutes, with `factory token oauth`. NetSuite uses a certificate's private key in place of a secret. The connector never sees either.
- **Long keys:** HubSpot, Jira, SAP, e-conomic, Uniconta, Odoo and Billy hand out keys that no mint can shorten. Give them as few rights as you can and an expiry date. Set `rotate_by` in `connector.yaml` before a reviewer marks the connector reviewed.

## Not here yet

QuickBooks is next in line. Make one with `npm run factory -- integrations new <name>` and the shared code in `integrations/_lib/`.
