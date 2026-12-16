// SAP Business One tools: read only, through the Service Layer (OData) on the company's own server. The connector logs in with the
// company database, user and password from the Connect form, keeps the B1SESSION cookie, and logs in again when it runs out.
// Every tool here is listed under `read` in connector.yaml.
import { makeGet, need, type Fetch, type Get } from "../../_lib/http.mts";
import { list, page, PAGE, quoted } from "../../_lib/odata.mts";
import type { Args, ReadTool } from "../../_lib/server.mts";
import { cookieSession } from "../../_lib/session.mts";

const listOf = (name: string, what: string, entity: string): ReadTool => ({
  name,
  description: `List ${what}.`,
  inputs: PAGE,
  path: (a: Args) => list(entity, a),
  shape: page,
});

export const TOOLS: ReadTool[] = [
  listOf("b1_list_business_partners", "business partners (customers, suppliers and leads)", "BusinessPartners"),
  {
    name: "b1_get_business_partner",
    description: "Get one business partner by its card code.",
    inputs: { code: { type: "string", description: "Card code, such as C20000.", required: true } },
    path: (a) => `BusinessPartners(${quoted(a.code, "code")})`,
  },
  listOf("b1_list_items", "items", "Items"),
  listOf("b1_list_orders", "sales orders", "Orders"),
  listOf("b1_list_invoices", "A/R invoices", "Invoices"),
  listOf("b1_list_purchase_orders", "purchase orders", "PurchaseOrders"),
];

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  let get: Get | undefined;
  return (path) => {
    if (!get) {
      const v = need(env, ["B1_HOST", "B1_PORT", "B1_COMPANY_DB", "B1_USER", "B1_PASSWORD"]);
      if (!/^\d{2,5}$/.test(v.B1_PORT!)) throw new Error("B1_PORT must be a port number, such as 50000");
      const base = `https://${v.B1_HOST}:${v.B1_PORT}/b1s/v2`;
      const session = cookieSession(`${base}/Login`, { CompanyDB: v.B1_COMPANY_DB!, UserName: v.B1_USER!, Password: v.B1_PASSWORD! }, fetcher);
      get = makeGet(base, session.headers, fetcher, session.renew);
    }
    return get(path);
  };
}
