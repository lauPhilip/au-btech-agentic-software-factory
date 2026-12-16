// Business Central tools: read only, through API v2.0. The connector gets a token minted from the client ID and secret in the Connect
// form (`factory token oauth`, see connector.yaml), plus the tenant and environment as settings. It calls only
// api.businesscentral.dynamics.com. Every tool here is listed under `read` in connector.yaml.
import { makeGet, need, type Fetch, type Get } from "../../_lib/http.mts";
import { guid, list, page, PAGE } from "../../_lib/odata.mts";
import type { Args, Input, ReadTool } from "../../_lib/server.mts";

const COMPANY: Record<string, Input> = { company: { type: "string", description: "Company id, from bc_list_companies.", required: true } };

const listOf = (name: string, what: string, entity: string): ReadTool => ({
  name,
  description: `List ${what} in one company.`,
  inputs: { ...COMPANY, ...PAGE },
  path: (a: Args) => list(`companies(${guid(a.company, "company")})/${entity}`, a),
  shape: page,
});

export const TOOLS: ReadTool[] = [
  { name: "bc_list_companies", description: "List the companies in this environment.", path: () => "companies", shape: page },
  listOf("bc_list_customers", "customers", "customers"),
  {
    name: "bc_get_customer",
    description: "Get one customer by id.",
    inputs: { ...COMPANY, id: { type: "string", description: "Customer id.", required: true } },
    path: (a) => `companies(${guid(a.company, "company")})/customers(${guid(a.id)})`,
  },
  listOf("bc_list_vendors", "vendors", "vendors"),
  listOf("bc_list_items", "items (products and services)", "items"),
  listOf("bc_list_sales_orders", "sales orders", "salesOrders"),
  listOf("bc_list_sales_invoices", "sales invoices", "salesInvoices"),
  listOf("bc_list_purchase_invoices", "purchase invoices", "purchaseInvoices"),
  listOf("bc_list_accounts", "the chart of accounts", "accounts"),
  listOf("bc_list_general_ledger_entries", "general ledger entries", "generalLedgerEntries"),
];

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => {
    const v = need(env, ["BC_TENANT", "BC_ENVIRONMENT", "BC_TOKEN"]);
    const base = `https://api.businesscentral.dynamics.com/v2.0/${encodeURIComponent(v.BC_TENANT!)}/${encodeURIComponent(v.BC_ENVIRONMENT!)}/api/v2.0`;
    return makeGet(base, () => ({ authorization: `Bearer ${v.BC_TOKEN}` }), fetcher)(path);
  };
}
