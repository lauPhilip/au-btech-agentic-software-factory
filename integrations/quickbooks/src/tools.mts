// QuickBooks Online tools: read only, through the Accounting API on the sandbox host for one company (the realm ID that the browser
// sign-in saves). Lists use the query endpoint with a fixed entity, so an agent only adds a WHERE filter and paging. Every call sends
// minorversion=75, the lowest version Intuit still serves. The token is minted from the saved refresh token (see connector.yaml).
// TOOLS are listed under `read` in connector.yaml and WRITES under `write`: a customer or an estimate, which do not post to the books.
// Writes stay off until QBO_WRITES is on.
import { makeGet, makeSend, need, query, type Fetch, type Get, type Send } from "../../_lib/http.mts";
import type { Input, ReadTool } from "../../_lib/server.mts";
import type { WriteTool } from "../../_lib/write.mts";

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

const ID = /^\d{1,20}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
type Line = { item: string; text?: string; quantity: number; price: number };

export const WRITES: WriteTool[] = [
  {
    name: "quickbooks_create_customer",
    description: "Add a customer. It can be edited or made inactive again.",
    inputs: {
      name: { type: "string", description: "Display name, unique in the company.", required: true },
      email: { type: "string", description: "Email address." },
    },
    method: "POST",
    path: () => query("customer", { minorversion: VERSION }),
    body: (a) => ({ DisplayName: a.name, ...(a.email ? { PrimaryEmailAddr: { Address: a.email } } : {}) }),
    shape: (b) => ({ id: (b as { Customer?: { Id?: string } }).Customer?.Id }),
  },
  {
    name: "quickbooks_create_estimate",
    description: "Make an estimate (quote). It does not post to the books and can be changed or deleted.",
    inputs: {
      customer: { type: "string", description: "Customer id, from quickbooks_list_customers.", required: true },
      date: { type: "string", description: "Estimate date, YYYY-MM-DD. Today if left out." },
      lines: {
        type: "list",
        description: "Estimate lines.",
        required: true,
        max: 50,
        items: {
          item: { type: "string", description: "Product or service id, from quickbooks_list_items.", required: true },
          text: { type: "string", description: "Line text." },
          quantity: { type: "number", description: "How many.", required: true },
          price: { type: "number", description: "Unit price.", required: true },
        },
      },
    },
    method: "POST",
    path: () => query("estimate", { minorversion: VERSION }),
    body: (a) => {
      if (!ID.test(String(a.customer))) throw new Error('"customer" must be a QuickBooks id, digits only');
      if (a.date !== undefined && !DATE.test(a.date as string)) throw new Error(`"date" must look like 2026-12-31`);
      const Line = (a.lines as Line[]).map((l) => {
        if (!ID.test(l.item)) throw new Error('"item" must be a QuickBooks id, digits only');
        const detail = { ItemRef: { value: l.item }, Qty: l.quantity, UnitPrice: l.price };
        const amount = Math.round(l.quantity * l.price * 100) / 100;
        return { DetailType: "SalesItemLineDetail", Amount: amount, ...(l.text ? { Description: l.text } : {}), SalesItemLineDetail: detail };
      });
      return { CustomerRef: { value: a.customer }, ...(a.date ? { TxnDate: a.date } : {}), Line };
    },
    shape: (b) => {
      const e = (b as { Estimate?: { Id?: string; DocNumber?: string; TotalAmt?: number } }).Estimate;
      return { id: e?.Id, number: e?.DocNumber, total: e?.TotalAmt };
    },
  },
];

function company(env: Record<string, string | undefined>) {
  const { QBO_TOKEN: token, QBO_REALM_ID: realm } = need(env, ["QBO_TOKEN", "QBO_REALM_ID"]);
  if (!ID.test(realm!)) throw new Error("QBO_REALM_ID must be the company id, digits only; sign in again");
  return { realm: realm!, base: `https://sandbox-quickbooks.api.intuit.com/v3/company/${realm}`, headers: () => ({ authorization: `Bearer ${token}` }) };
}

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => {
    const c = company(env);
    return makeGet(c.base, c.headers, fetcher)(path.replace("companyinfo/{realm}", `companyinfo/${c.realm}`));
  };
}

export function connectSend(env: Record<string, string | undefined>, fetcher?: Fetch): Send {
  return (method, path, body) => {
    const c = company(env);
    return makeSend(c.base, c.headers, fetcher)(method, path, body);
  };
}
