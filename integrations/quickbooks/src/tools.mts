// QuickBooks Online tools: read only, through the Accounting API on the sandbox host for one company (the realm ID that the browser
// sign-in saves). Lists use the query endpoint with a fixed entity, so an agent only adds a WHERE filter and paging. Every call sends
// minorversion=75, the lowest version Intuit still serves. The token is minted from the saved refresh token (see connector.yaml).
// Every tool here is listed under `read` in connector.yaml.
import { makeGet, need, query, type Fetch, type Get } from "../../_lib/http.mts";
import type { Input, ReadTool } from "../../_lib/server.mts";

const VERSION = 75;
const PAGE: Record<string, Input> = {
  where: { type: "string", description: "QuickBooks query filter without WHERE, such as Balance > '0'." },
  startPosition: { type: "integer", description: "First row to return, from 1." },
  maxResults: { type: "integer", description: "Rows to return, 100 if left out.", max: 1000 },
};

function select(entity: string, a: Record<string, unknown>): string {
  const where = typeof a.where === "string" ? a.where.trim() : "";
  if (where.includes(";") || /^where\b/i.test(where)) throw new Error('"where" must be one filter, without WHERE or ";"');
  const filter = where ? ` WHERE ${where}` : "";
  const sql = `SELECT * FROM ${entity}${filter} STARTPOSITION ${Number(a.startPosition ?? 1)} MAXRESULTS ${Number(a.maxResults ?? 100)}`;
  return query("query", { query: sql, minorversion: VERSION });
}

const listOf = (name: string, what: string, entity: string): ReadTool => ({
  name,
  description: `List ${what}.`,
  inputs: PAGE,
  path: (a) => select(entity, a),
});

const getOne = (name: string, what: string, path: string): ReadTool => ({
  name,
  description: `Get one ${what}.`,
  inputs: { id: { type: "string", description: `Id of the ${what}, from the list tool.`, required: true } },
  path: (a) => {
    if (!/^\d{1,20}$/.test(String(a.id))) throw new Error('"id" must be a QuickBooks id, digits only');
    return query(`${path}/${String(a.id)}`, { minorversion: VERSION });
  },
});

export const TOOLS: ReadTool[] = [
  {
    name: "quickbooks_get_company_info",
    description: "Get the company: name, country, address and fiscal year start.",
    path: () => query("companyinfo/{realm}", { minorversion: VERSION }),
  },
  listOf("quickbooks_list_accounts", "the chart of accounts", "Account"),
  listOf("quickbooks_list_customers", "customers", "Customer"),
  listOf("quickbooks_list_vendors", "vendors (suppliers)", "Vendor"),
  listOf("quickbooks_list_items", "products and services", "Item"),
  listOf("quickbooks_list_invoices", "sales invoices", "Invoice"),
  getOne("quickbooks_get_invoice", "invoice", "invoice"),
  listOf("quickbooks_list_bills", "bills (purchases)", "Bill"),
  listOf("quickbooks_list_payments", "customer payments", "Payment"),
];

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => {
    const { QBO_TOKEN: token, QBO_REALM_ID: realm } = need(env, ["QBO_TOKEN", "QBO_REALM_ID"]);
    if (!/^\d{1,20}$/.test(realm!)) throw new Error("QBO_REALM_ID must be the company id, digits only; sign in again");
    const base = `https://sandbox-quickbooks.api.intuit.com/v3/company/${realm}`;
    return makeGet(base, () => ({ authorization: `Bearer ${token}` }), fetcher)(path.replace("companyinfo/{realm}", `companyinfo/${realm}`));
  };
}
