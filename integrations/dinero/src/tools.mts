// Dinero tools, through Dinero's API at api.dinero.dk for one organisation. The connector gets a one-hour token that the
// Wizard swaps for the personal integration's client ID, secret and API key (`factory token oauth`, see connector.yaml). Dinero allows
// 60 calls a minute. TOOLS are listed under `read` in connector.yaml and WRITES under `write`: they add a contact or a draft invoice (never
// booked or sent), and stay off until DINERO_WRITES is on.
import { makeGet, makeSend, need, query, type Fetch, type Get, type Send } from "../../_lib/http.mts";
import type { Input, ReadTool } from "../../_lib/server.mts";
import type { WriteTool } from "../../_lib/write.mts";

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

type Line = { text: string; quantity: number; price: number; account: number };

export const WRITES: WriteTool[] = [
  {
    name: "dinero_create_contact",
    description: "Add a contact (customer or supplier). It can be edited or deleted again.",
    inputs: {
      name: { type: "string", description: "Contact name.", required: true },
      email: { type: "string", description: "Email address." },
      country: { type: "string", description: "Two-letter country code, DK if left out." },
    },
    method: "POST",
    path: () => "contacts",
    body: (a) => {
      const country = (a.country as string | undefined) ?? "DK";
      if (!/^[A-Z]{2}$/.test(country)) throw new Error(`"country" must be a two-letter code such as DK`);
      return { Name: a.name, CountryKey: country, IsPerson: false, ...(a.email ? { Email: a.email } : {}) };
    },
    shape: (b) => ({ guid: (b as { ContactGuid?: string }).ContactGuid }),
  },
  {
    name: "dinero_create_draft_invoice",
    description: "Make a draft sales invoice. It is not booked or sent, so it can be changed or deleted.",
    inputs: {
      contact: { type: "string", description: "Contact id, from dinero_list_contacts.", required: true },
      date: { type: "string", description: "Invoice date, YYYY-MM-DD. Today if left out." },
      lines: {
        type: "list",
        description: "Invoice lines.",
        required: true,
        max: 50,
        items: {
          text: { type: "string", description: "What was sold.", required: true },
          quantity: { type: "number", description: "How many.", required: true },
          price: { type: "number", description: "Unit price without VAT, in DKK.", required: true },
          account: { type: "integer", description: "Revenue account number, such as 1000.", required: true },
        },
      },
    },
    method: "POST",
    path: () => "invoices",
    body: (a) => {
      if (!GUID.test(a.contact as string)) throw new Error(`"contact" must be an id like 00000000-0000-0000-0000-000000000000`);
      if (a.date !== undefined && !DATE.test(a.date as string)) throw new Error(`"date" must look like 2026-12-31`);
      return {
        ContactGuid: a.contact,
        ...(a.date ? { Date: a.date } : {}),
        ProductLines: (a.lines as Line[]).map((l) => ({
          Description: l.text,
          Quantity: l.quantity,
          BaseAmountValue: l.price,
          AccountNumber: l.account,
          Unit: "parts",
          LineType: "Product",
        })),
      };
    },
    shape: (b) => ({ guid: (b as { Guid?: string }).Guid }),
  },
];

function organisation(env: Record<string, string | undefined>) {
  const v = need(env, ["DINERO_ORG_ID", "DINERO_TOKEN"]);
  if (!/^\d{1,12}$/.test(v.DINERO_ORG_ID!)) throw new Error("DINERO_ORG_ID must be the organisation's number");
  return { base: `https://api.dinero.dk/v1/${v.DINERO_ORG_ID}`, headers: () => ({ authorization: `Bearer ${v.DINERO_TOKEN}` }) };
}

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => {
    const o = organisation(env);
    return makeGet(o.base, o.headers, fetcher)(path);
  };
}

export function connectSend(env: Record<string, string | undefined>, fetcher?: Fetch): Send {
  return (method, path, body) => {
    const o = organisation(env);
    return makeSend(o.base, o.headers, fetcher)(method, path, body);
  };
}
