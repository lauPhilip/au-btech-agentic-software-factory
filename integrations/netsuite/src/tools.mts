// NetSuite tools, through SuiteTalk REST web services for one account. Records are read with GET; SuiteQL runs over POST, and a query must
// be one SELECT. The connector gets a 60-minute token that the Wizard mints with a signed JWT (`factory token oauth --key`, see
// connector.yaml). TOOLS are listed under `read` in connector.yaml and WRITES under `write`: a customer or an estimate, which do not post
// to the ledger. NetSuite answers a new record with 204 and its URL. Writes stay off until NETSUITE_WRITES is on.
import { makeGet, makeSend, need, query, type Fetch, type Get, type Send } from "../../_lib/http.mts";
import type { Args, Input, ReadTool } from "../../_lib/server.mts";
import type { WriteTool } from "../../_lib/write.mts";

const TYPES: Record<string, string> = {
  customer: "customers",
  vendor: "vendors (suppliers)",
  inventoryItem: "inventory items",
  salesOrder: "sales orders",
  invoice: "invoices",
};

const PAGE: Record<string, Input> = {
  limit: { type: "integer", description: "Items per page, 20 if left out.", max: 1000 },
  offset: { type: "integer", description: "Items to skip, for the next page." },
};

const page = (a: Args) => ({ limit: (a.limit as number | undefined) ?? 20, offset: a.offset as number | undefined });

function ids(body: unknown): unknown {
  const b = body as { items?: { id?: string }[]; hasMore?: boolean; totalResults?: number };
  if (!b.items) return body;
  return { ids: b.items.map((i) => i.id), total: b.totalResults, more: b.hasMore };
}

const listOf = (name: string, type: string): ReadTool => ({
  name,
  description: `List the ids of ${TYPES[type]}. Get one with netsuite_get_record, or search with fields using netsuite_query.`,
  inputs: { ...PAGE, q: { type: "string", description: 'Record filter, such as companyName START_WITH "Adatum".' } },
  path: (a) => query(`record/v1/${type}`, { ...page(a), q: a.q as string }),
  shape: ids,
});

function select(text: unknown): string {
  const q = String(text).trim();
  if (!/^select\s/i.test(q) || q.includes(";") || q.length > 4000) throw new Error('"q" must be one SuiteQL SELECT, without ";"');
  return q;
}

export const TOOLS: ReadTool[] = [
  listOf("netsuite_list_customers", "customer"),
  listOf("netsuite_list_vendors", "vendor"),
  listOf("netsuite_list_items", "inventoryItem"),
  listOf("netsuite_list_sales_orders", "salesOrder"),
  listOf("netsuite_list_invoices", "invoice"),
  {
    name: "netsuite_get_record",
    description: `Get one record with its fields. Types: ${Object.keys(TYPES).join(", ")}.`,
    inputs: {
      type: { type: "string", description: "Record type, such as salesOrder.", required: true },
      id: { type: "string", description: "Internal id, from a list.", required: true },
    },
    path: (a) => {
      if (!(String(a.type) in TYPES)) throw new Error(`"type" must be one of ${Object.keys(TYPES).join(", ")}`);
      if (!/^\d{1,12}$/.test(String(a.id))) throw new Error('"id" must be a NetSuite internal id, such as 1234');
      return `record/v1/${String(a.type)}/${String(a.id)}`;
    },
  },
  {
    name: "netsuite_query",
    description: "Run one SuiteQL SELECT, such as SELECT id, companyname FROM customer WHERE companyname LIKE 'Ada%'.",
    inputs: { q: { type: "string", description: "One SuiteQL SELECT.", required: true }, ...PAGE },
    path: (a) => query("query/v1/suiteql", page(a)),
    body: (a) => ({ q: select(a.q) }),
    shape: (b) => {
      const r = b as { items?: unknown[]; hasMore?: boolean; totalResults?: number };
      return r.items ? { items: r.items, total: r.totalResults, more: r.hasMore } : b;
    },
  },
];

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^\d{1,12}$/;
type Line = { item: string; text?: string; quantity: number; price: number };

function ref(value: unknown, name: string) {
  if (!ID.test(String(value))) throw new Error(`"${name}" must be a NetSuite internal id, digits only`);
  return { id: String(value) };
}

const created = (b: unknown) => {
  const url = (b as { location?: string }).location ?? "";
  return { id: /\/(\d+)$/.exec(url)?.[1] ?? null, url };
};

export const WRITES: WriteTool[] = [
  {
    name: "netsuite_create_customer",
    description: "Add a company customer. It can be edited or made inactive again.",
    inputs: {
      name: { type: "string", description: "Company name.", required: true },
      email: { type: "string", description: "Email address." },
      subsidiary: { type: "string", description: "Subsidiary internal id. Needed in OneWorld accounts." },
    },
    method: "POST",
    path: () => "record/v1/customer",
    body: (a) => ({
      isPerson: false,
      companyName: a.name,
      ...(a.email ? { email: a.email } : {}),
      ...(a.subsidiary !== undefined ? { subsidiary: ref(a.subsidiary, "subsidiary") } : {}),
    }),
    shape: created,
  },
  {
    name: "netsuite_create_estimate",
    description: "Make an estimate (quote). It does not post to the ledger and can be changed or deleted.",
    inputs: {
      customer: { type: "string", description: "Customer internal id, from netsuite_list_customers.", required: true },
      date: { type: "string", description: "Estimate date, YYYY-MM-DD. Today if left out." },
      lines: {
        type: "list",
        description: "Estimate lines.",
        required: true,
        max: 50,
        items: {
          item: { type: "string", description: "Item internal id, from netsuite_list_items.", required: true },
          text: { type: "string", description: "Line text." },
          quantity: { type: "number", description: "How many.", required: true },
          price: { type: "number", description: "Unit price.", required: true },
        },
      },
    },
    method: "POST",
    path: () => "record/v1/estimate",
    body: (a) => {
      if (a.date !== undefined && !DATE.test(a.date as string)) throw new Error(`"date" must look like 2026-12-31`);
      const items = (a.lines as Line[]).map((l) => ({
        item: ref(l.item, "item"),
        quantity: l.quantity,
        rate: l.price,
        ...(l.text ? { description: l.text } : {}),
      }));
      return { entity: ref(a.customer, "customer"), ...(a.date ? { tranDate: a.date } : {}), item: { items } };
    },
    shape: created,
  },
];

function account(env: Record<string, string | undefined>) {
  const v = need(env, ["NETSUITE_ACCOUNT", "NETSUITE_TOKEN"]);
  if (!/^[a-z0-9-]{1,40}$/.test(v.NETSUITE_ACCOUNT!)) throw new Error("NETSUITE_ACCOUNT must be like 1234567-sb1 (lower case, - for _)");
  const headers = { authorization: `Bearer ${v.NETSUITE_TOKEN}`, prefer: "transient" };
  return { base: `https://${v.NETSUITE_ACCOUNT}.suitetalk.api.netsuite.com/services/rest`, headers: () => headers };
}

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path, body) => {
    const a = account(env);
    return makeGet(a.base, a.headers, fetcher)(path, body);
  };
}

export function connectSend(env: Record<string, string | undefined>, fetcher?: Fetch): Send {
  return (method, path, body) => {
    const a = account(env);
    return makeSend(a.base, a.headers, fetcher)(method, path, body);
  };
}
