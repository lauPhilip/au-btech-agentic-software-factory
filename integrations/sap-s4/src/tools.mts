// SAP S/4HANA tools: read only, through SAP's OData APIs. Against SAP's public sandbox (sandbox.api.sap.com, read only) the connector
// sends the APIKey header from the Connect form. Against the company's own system it signs in as a communication user (Basic). Keys
// are quoted before they go in a path. Every tool here is listed under `read` in connector.yaml. No RFC: that needs SAP's licensed library.
import { makeGet, need, type Fetch, type Get } from "../../_lib/http.mts";
import { list, page, PAGE, quoted } from "../../_lib/odata.mts";
import type { Args, ReadTool } from "../../_lib/server.mts";

const SANDBOX = "sandbox.api.sap.com";

const listOf = (name: string, what: string, service: string, entity: string): ReadTool => ({
  name,
  description: `List ${what}.`,
  inputs: PAGE,
  path: (a: Args) => list(`${service}/${entity}`, a, { $format: "json" }),
  shape: page,
});

const getOne = (name: string, what: string, service: string, entity: string, expand?: string): ReadTool => ({
  name,
  description: `Get one ${what} by its number.`,
  inputs: { id: { type: "string", description: `The ${what} number.`, required: true } },
  path: (a: Args) => `${service}/${entity}(${quoted(a.id)})?$format=json${expand ? `&$expand=${expand}` : ""}`,
  shape: page,
});

export const TOOLS: ReadTool[] = [
  listOf("sap_list_business_partners", "business partners (customers and suppliers)", "API_BUSINESS_PARTNER", "A_BusinessPartner"),
  getOne("sap_get_business_partner", "business partner", "API_BUSINESS_PARTNER", "A_BusinessPartner", "to_BusinessPartnerAddress"),
  listOf("sap_list_products", "products", "API_PRODUCT_SRV", "A_Product"),
  listOf("sap_list_sales_orders", "sales orders", "API_SALES_ORDER_SRV", "A_SalesOrder"),
  getOne("sap_get_sales_order", "sales order", "API_SALES_ORDER_SRV", "A_SalesOrder", "to_Item"),
  listOf("sap_list_purchase_orders", "purchase orders", "API_PURCHASEORDER_PROCESS_SRV", "A_PurchaseOrder"),
  listOf("sap_list_journal_entry_items", "journal entry items (general ledger)", "API_JOURNALENTRYITEMBASIC_SRV", "A_JournalEntryItemBasic"),
];

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => {
    const { SAP_HOST: host } = need(env, ["SAP_HOST"]);
    const sandbox = host === SANDBOX;
    const keys = need(env, sandbox ? ["SAP_API_KEY"] : ["SAP_USER", "SAP_PASSWORD"]);
    const headers = sandbox
      ? { APIKey: keys.SAP_API_KEY! }
      : { authorization: `Basic ${Buffer.from(`${keys.SAP_USER}:${keys.SAP_PASSWORD}`).toString("base64")}` };
    return makeGet(`https://${host}${sandbox ? "/s4hanacloud" : ""}/sap/opu/odata/sap`, () => headers, fetcher)(path);
  };
}
