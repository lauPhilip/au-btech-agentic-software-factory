// Business Central tools, through API v2.0. The connector gets a token minted from the client ID and secret in the Connect form
// (`factory token oauth`, see connector.yaml), plus the tenant and environment as settings. It calls only api.businesscentral.dynamics.com.
// TOOLS are listed under `read` in connector.yaml and WRITES under `write`: they add a customer or a draft sales invoice with its lines
// (never posted), and stay off until BC_WRITES is on.
import { makeGet, makeSend, need, type Fetch, type Get, type Send } from "../../_lib/http.mts";
import { guid, list, page, PAGE } from "../../_lib/odata.mts";
import type { Args, Input, ReadTool } from "../../_lib/server.mts";
import type { WriteTool } from "../../_lib/write.mts";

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

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const created = (b: unknown) => {
  const { id, number, displayName, status } = b as Record<string, unknown>;
  return { id, number, ...(displayName ? { displayName } : {}), ...(status ? { status } : {}) };
};

type Line = { item: string; quantity: number; price?: number };

export const WRITES: WriteTool[] = [
  {
    name: "bc_create_customer",
    description: "Add a customer to one company. It can be edited or deleted again.",
    inputs: {
      ...COMPANY,
      name: { type: "string", description: "Customer name.", required: true },
      email: { type: "string", description: "Email address." },
    },
    method: "POST",
    path: (a) => `companies(${guid(a.company, "company")})/customers`,
    body: (a) => ({ displayName: a.name, ...(a.email ? { email: a.email } : {}) }),
    shape: created,
  },
  {
    name: "bc_create_sales_invoice",
    description: "Make a draft sales invoice with item lines. It is not posted, so it can be changed or deleted.",
    inputs: {
      ...COMPANY,
      customer: { type: "string", description: "Customer number, such as 10000.", required: true },
      date: { type: "string", description: "Invoice date, YYYY-MM-DD. Today if left out." },
      lines: {
        type: "list",
        description: "Item lines.",
        required: true,
        max: 50,
        items: {
          item: { type: "string", description: "Item number, such as 1896-S.", required: true },
          quantity: { type: "number", description: "How many.", required: true },
          price: { type: "number", description: "Unit price; the item's price if left out." },
        },
      },
    },
    method: "POST",
    path: (a) => `companies(${guid(a.company, "company")})/salesInvoices`,
    body: (a) => {
      if (a.date !== undefined && !DATE.test(a.date as string)) throw new Error(`"date" must look like 2026-12-31`);
      return {
        customerNumber: a.customer,
        ...(a.date ? { invoiceDate: a.date } : {}),
        salesInvoiceLines: (a.lines as Line[]).map((l) => ({
          lineType: "Item",
          lineObjectNumber: l.item,
          quantity: l.quantity,
          ...(l.price !== undefined ? { unitPrice: l.price } : {}),
        })),
      };
    },
    shape: created,
  },
];

function environment(env: Record<string, string | undefined>) {
  const v = need(env, ["BC_TENANT", "BC_ENVIRONMENT", "BC_TOKEN"]);
  const base = `https://api.businesscentral.dynamics.com/v2.0/${encodeURIComponent(v.BC_TENANT!)}/${encodeURIComponent(v.BC_ENVIRONMENT!)}/api/v2.0`;
  return { base, headers: () => ({ authorization: `Bearer ${v.BC_TOKEN}` }) };
}

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => {
    const e = environment(env);
    return makeGet(e.base, e.headers, fetcher)(path);
  };
}

export function connectSend(env: Record<string, string | undefined>, fetcher?: Fetch): Send {
  return (method, path, body) => {
    const e = environment(env);
    return makeSend(e.base, e.headers, fetcher)(method, path, body);
  };
}
