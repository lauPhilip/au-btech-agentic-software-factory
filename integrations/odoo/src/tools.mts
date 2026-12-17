// Odoo tools, through the JSON-2 API (Odoo 19 and later) with a user's API key. Odoo reads over POST, so each tool fixes the model and the
// method (search_read, read or context_get) and builds the body; the agent only gives a domain, fields and paging, which are checked
// first. TOOLS are listed under `read` in connector.yaml and WRITES under `write`: they call `create` on a contact or a draft customer
// invoice (never posted or sent), and stay off until ODOO_WRITES is on.
import { makeGet, makeSend, need, origin, type Fetch, type Get, type Send } from "../../_lib/http.mts";
import type { Args, Input, ReadTool } from "../../_lib/server.mts";
import type { WriteTool } from "../../_lib/write.mts";

const MODELS: Record<string, { label: string; fields: string[]; domain?: unknown[] }> = {
  "res.partner": { label: "contacts and companies", fields: ["name", "email", "phone", "is_company", "vat", "country_id"] },
  "product.product": { label: "products", fields: ["default_code", "name", "list_price", "type"] },
  "sale.order": { label: "sales orders", fields: ["name", "partner_id", "date_order", "state", "amount_total"] },
  "account.move": {
    label: "invoices, bills and credit notes",
    fields: ["name", "move_type", "partner_id", "invoice_date", "state", "payment_state", "amount_total"],
    domain: [["move_type", "!=", "entry"]],
  },
  "account.account": { label: "accounts (chart of accounts)", fields: ["code", "name", "account_type"] },
};

const NAME = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/;
const OPS = new Set(["=", "!=", ">", ">=", "<", "<=", "like", "ilike", "not like", "not ilike", "in", "not in", "child_of", "parent_of", "=like", "=ilike"]);

const LIST: Record<string, Input> = {
  domain: { type: "string", description: 'Odoo domain as JSON, such as [["is_company", "=", true]].' },
  fields: { type: "string", description: "Fields to return, separated by commas. Leave out for the usual ones." },
  limit: { type: "integer", description: "Records per page, 20 if left out.", max: 1000 },
  offset: { type: "integer", description: "Records to skip, for the next page." },
  order: { type: "string", description: "Sort order, such as date_order desc." },
};

function domain(text: unknown): unknown[] {
  if (text === undefined) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(text));
  } catch {
    throw new Error('"domain" must be JSON, such as [["name", "ilike", "Adatum"]]');
  }
  const scalar = (v: unknown) => v === null || ["string", "number", "boolean"].includes(typeof v);
  const ok = (t: unknown) =>
    ["&", "|", "!"].includes(t as string) ||
    (Array.isArray(t) && t.length === 3 && NAME.test(String(t[0])) && OPS.has(String(t[1])) && (scalar(t[2]) || (Array.isArray(t[2]) && t[2].every(scalar))));
  if (!Array.isArray(parsed) || !parsed.every(ok)) throw new Error('"domain" must be a list of ["field", "operator", value] terms');
  return parsed;
}

function fields(text: unknown, fallback: string[]): string[] {
  if (text === undefined) return fallback;
  const list = String(text)
    .split(",")
    .map((f) => f.trim());
  if (!list.every((f) => NAME.test(f))) throw new Error('"fields" must be field names separated by commas');
  return list;
}

function order(text: unknown): string | undefined {
  if (text === undefined) return undefined;
  if (!/^[a-z_]+( (asc|desc))?(, ?[a-z_]+( (asc|desc))?)*$/.test(String(text))) throw new Error('"order" must be like date_order desc');
  return String(text);
}

const listOf = (name: string, model: string): ReadTool => ({
  name,
  description: `List ${MODELS[model]!.label}.`,
  inputs: LIST,
  path: () => `${model}/search_read`,
  body: (a: Args) => ({
    domain: [...(MODELS[model]!.domain ?? []), ...domain(a.domain)],
    fields: fields(a.fields, MODELS[model]!.fields),
    limit: (a.limit as number | undefined) ?? 20,
    offset: (a.offset as number | undefined) ?? 0,
    ...(a.order === undefined ? {} : { order: order(a.order) }),
  }),
});

export const TOOLS: ReadTool[] = [
  {
    name: "odoo_who_am_i",
    description: "Show the user the key belongs to: language, time zone and user id.",
    path: () => "res.users/context_get",
    body: () => ({}),
  },
  listOf("odoo_list_partners", "res.partner"),
  listOf("odoo_list_products", "product.product"),
  listOf("odoo_list_sale_orders", "sale.order"),
  listOf("odoo_list_invoices", "account.move"),
  listOf("odoo_list_accounts", "account.account"),
  {
    name: "odoo_read_record",
    description: `Read one record with all its fields. Models: ${Object.keys(MODELS).join(", ")}.`,
    inputs: {
      model: { type: "string", description: "The model, such as sale.order.", required: true },
      id: { type: "integer", description: "The record id.", required: true },
    },
    path: (a) => {
      if (!(String(a.model) in MODELS)) throw new Error(`"model" must be one of ${Object.keys(MODELS).join(", ")}`);
      return `${String(a.model)}/read`;
    },
    body: (a) => ({ ids: [a.id] }),
  },
];

const DATE = /^\d{4}-\d{2}-\d{2}$/;
type Line = { product: number; text?: string; quantity: number; price: number };
const created = (b: unknown) => ({ id: Array.isArray(b) ? b[0] : b });

export const WRITES: WriteTool[] = [
  {
    name: "odoo_create_partner",
    description: "Add a contact or company. It can be edited or archived again.",
    inputs: {
      name: { type: "string", description: "Name.", required: true },
      email: { type: "string", description: "Email address." },
      company: { type: "boolean", description: "true for a company, false for a person. true if left out." },
    },
    method: "POST",
    path: () => "res.partner/create",
    body: (a) => ({ vals_list: [{ name: a.name, is_company: a.company ?? true, ...(a.email ? { email: a.email } : {}) }] }),
    shape: created,
  },
  {
    name: "odoo_create_draft_invoice",
    description: "Make a draft customer invoice. It is not posted or sent, so it can be changed or deleted.",
    inputs: {
      partner: { type: "integer", description: "Customer id, from odoo_list_partners.", required: true },
      date: { type: "string", description: "Invoice date, YYYY-MM-DD. Set when posted if left out." },
      lines: {
        type: "list",
        description: "Invoice lines.",
        required: true,
        max: 50,
        items: {
          product: { type: "integer", description: "Product id, from odoo_list_products.", required: true },
          text: { type: "string", description: "Line text. The product name if left out." },
          quantity: { type: "number", description: "How many.", required: true },
          price: { type: "number", description: "Unit price.", required: true },
        },
      },
    },
    method: "POST",
    path: () => "account.move/create",
    body: (a) => {
      if (a.date !== undefined && !DATE.test(a.date as string)) throw new Error(`"date" must look like 2026-12-31`);
      const lines = (a.lines as Line[]).map((l) => [
        0,
        0,
        { product_id: l.product, quantity: l.quantity, price_unit: l.price, ...(l.text ? { name: l.text } : {}) },
      ]);
      const move = { move_type: "out_invoice", partner_id: a.partner, ...(a.date ? { invoice_date: a.date } : {}) };
      return { vals_list: [{ ...move, invoice_line_ids: lines }] };
    },
    shape: created,
  },
];

function server(env: Record<string, string | undefined>) {
  const v = need(env, ["ODOO_HOST", "ODOO_API_KEY"]);
  const headers: Record<string, string> = { authorization: `bearer ${v.ODOO_API_KEY}` };
  if (env.ODOO_DB) headers["x-odoo-database"] = env.ODOO_DB;
  return { base: `${origin(v.ODOO_HOST!)}/json/2`, headers: () => headers };
}

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path, body) => {
    const s = server(env);
    return makeGet(s.base, s.headers, fetcher)(path, body);
  };
}

export function connectSend(env: Record<string, string | undefined>, fetcher?: Fetch): Send {
  return (method, path, body) => {
    const s = server(env);
    return makeSend(s.base, s.headers, fetcher)(method, path, body);
  };
}
