// Uniconta tools: read only, through the OData endpoint at odata.uniconta.com for one company. The connector signs in as a Uniconta user
// with Basic auth, from the Connect form. Every list takes OData paging and a filter. Every tool here is listed under `read` in connector.yaml.
import { makeGet, need, type Fetch, type Get } from "../../_lib/http.mts";
import { list, page, PAGE } from "../../_lib/odata.mts";
import type { ReadTool } from "../../_lib/server.mts";

const listOf = (name: string, what: string, entity: string): ReadTool => ({
  name,
  description: `List ${what}.`,
  inputs: PAGE,
  path: (a) => list(entity, a),
  shape: page,
});

export const TOOLS: ReadTool[] = [
  { name: "uniconta_list_endpoints", description: "List the endpoints this company offers.", path: () => "", shape: page },
  listOf("uniconta_list_debtors", "debtors (customers)", "DebtorClient"),
  listOf("uniconta_list_creditors", "creditors (suppliers)", "CreditorClient"),
  listOf("uniconta_list_items", "inventory items", "InvItemClient"),
  listOf("uniconta_list_sales_orders", "sales orders", "DebtorOrderClient"),
  listOf("uniconta_list_debtor_transactions", "debtor transactions. Filter on Date", "DebtorTransClient"),
  listOf("uniconta_list_postings", "ledger postings. Filter on Date", "GLTransClient"),
];

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => {
    const v = need(env, ["UNICONTA_COMPANY_ID", "UNICONTA_USER", "UNICONTA_PASSWORD"]);
    if (!/^\d{1,12}$/.test(v.UNICONTA_COMPANY_ID!)) throw new Error("UNICONTA_COMPANY_ID must be the company's number");
    const basic = Buffer.from(`${v.UNICONTA_USER}:${v.UNICONTA_PASSWORD}`).toString("base64");
    return makeGet(`https://odata.uniconta.com/odata/${v.UNICONTA_COMPANY_ID}`, () => ({ authorization: `Basic ${basic}` }), fetcher)(path);
  };
}
