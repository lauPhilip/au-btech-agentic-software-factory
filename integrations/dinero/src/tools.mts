// Dinero tools: read only, through Dinero's API at api.dinero.dk for one organisation. The connector gets a one-hour token that the
// Wizard swaps for the personal integration's client ID, secret and API key (`factory token oauth`, see connector.yaml). Dinero allows
// 60 calls a minute. Every tool here is listed under `read` in connector.yaml.
import { makeGet, need, query, type Fetch, type Get } from "../../_lib/http.mts";
import type { Input, ReadTool } from "../../_lib/server.mts";

const PAGE: Record<string, Input> = {
  page: { type: "integer", description: "Page to read, from 0." },
  pageSize: { type: "integer", description: "Items per page, 20 if left out.", max: 1000 },
  queryFilter: { type: "string", description: "Dinero filter, such as Name contains 'Adatum'." },
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const listOf = (name: string, what: string, path: string): ReadTool => ({
  name,
  description: `List ${what}.`,
  inputs: PAGE,
  path: (a) => query(path, { page: a.page as number, pageSize: (a.pageSize as number | undefined) ?? 20, queryFilter: a.queryFilter as string }),
  shape: (b) => {
    const { Collection, Pagination } = b as { Collection?: unknown[]; Pagination?: { Result?: number; Page?: number } };
    return Collection ? { items: Collection, total: Pagination?.Result, page: Pagination?.Page } : b;
  },
});

export const TOOLS: ReadTool[] = [
  { name: "dinero_list_accounts", description: "List the chart of accounts (entry accounts).", path: () => "accounts/entry" },
  listOf("dinero_list_contacts", "contacts (customers and suppliers)", "contacts"),
  listOf("dinero_list_products", "products", "products"),
  listOf("dinero_list_invoices", "sales invoices", "invoices"),
  {
    name: "dinero_get_invoice",
    description: "Get one sales invoice with its lines.",
    inputs: { guid: { type: "string", description: "Invoice id, from dinero_list_invoices.", required: true } },
    path: (a) => {
      if (typeof a.guid !== "string" || !GUID.test(a.guid)) throw new Error(`"guid" must be an id like 00000000-0000-0000-0000-000000000000`);
      return `invoices/${a.guid}`;
    },
  },
  {
    name: "dinero_list_entries",
    description: "List posted entries (bookkeeping lines) between two dates.",
    inputs: {
      fromDate: { type: "string", description: "From date, YYYY-MM-DD.", required: true },
      toDate: { type: "string", description: "To date, YYYY-MM-DD.", required: true },
    },
    path: (a) => {
      if (!DATE.test(String(a.fromDate)) || !DATE.test(String(a.toDate))) throw new Error(`"fromDate" and "toDate" must be dates like 2026-01-31`);
      return query("entries", { fromDate: a.fromDate as string, toDate: a.toDate as string });
    },
  },
];

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => {
    const v = need(env, ["DINERO_ORG_ID", "DINERO_TOKEN"]);
    if (!/^\d{1,12}$/.test(v.DINERO_ORG_ID!)) throw new Error("DINERO_ORG_ID must be the organisation's number");
    return makeGet(`https://api.dinero.dk/v1/${v.DINERO_ORG_ID}`, () => ({ authorization: `Bearer ${v.DINERO_TOKEN}` }), fetcher)(path);
  };
}
