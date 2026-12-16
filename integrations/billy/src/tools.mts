// Billy tools: read only, through the Billy API v2 at api.billysbilling.com for the company the access token belongs to. The token goes in
// the X-Access-Token header. Every tool here is listed under `read` in connector.yaml.
import { makeGet, need, query, type Fetch, type Get } from "../../_lib/http.mts";
import type { Input, ReadTool } from "../../_lib/server.mts";

const PAGE: Record<string, Input> = {
  page: { type: "integer", description: "Page to read, from 1." },
  pageSize: { type: "integer", description: "Items per page, 20 if left out.", max: 1000 },
};

const listOf = (name: string, what: string, path: string): ReadTool => ({
  name,
  description: `List ${what}.`,
  inputs: PAGE,
  path: (a) => query(path, { page: (a.page as number | undefined) ?? 1, pageSize: (a.pageSize as number | undefined) ?? 20 }),
});

export const TOOLS: ReadTool[] = [
  { name: "billy_get_organization", description: "Get the company the token belongs to.", path: () => "organization" },
  listOf("billy_list_accounts", "the chart of accounts", "accounts"),
  listOf("billy_list_contacts", "contacts (customers and suppliers)", "contacts"),
  listOf("billy_list_products", "products", "products"),
  listOf("billy_list_invoices", "sales invoices", "invoices"),
  {
    name: "billy_get_invoice",
    description: "Get one sales invoice.",
    inputs: { id: { type: "string", description: "Invoice id, from billy_list_invoices.", required: true } },
    path: (a) => {
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(String(a.id))) throw new Error('"id" must be a Billy id, letters and digits only');
      return `invoices/${String(a.id)}`;
    },
  },
  listOf("billy_list_bills", "bills (purchases)", "bills"),
  listOf("billy_list_postings", "postings (bookkeeping lines)", "postings"),
];

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => {
    const { BILLY_ACCESS_TOKEN: token } = need(env, ["BILLY_ACCESS_TOKEN"]);
    return makeGet("https://api.billysbilling.com/v2", () => ({ "x-access-token": token! }), fetcher)(path);
  };
}
