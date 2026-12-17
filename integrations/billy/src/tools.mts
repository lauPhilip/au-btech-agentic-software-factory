// Billy tools, through the Billy API v2 at api.billysbilling.com for the company the access token belongs to. The token goes in the
// X-Access-Token header. TOOLS are listed under `read` in connector.yaml and WRITES under `write`: they add a contact or a draft invoice
// (never approved or sent), and stay off until BILLY_WRITES is on.
import { makeGet, makeSend, need, query, type Fetch, type Get, type Send } from "../../_lib/http.mts";
import type { Input, ReadTool } from "../../_lib/server.mts";
import type { Args } from "../../_lib/inputs.mts";
import type { WriteTool } from "../../_lib/write.mts";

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

const ID = /^[A-Za-z0-9_-]{1,40}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ORG: Input = { type: "string", description: "Company id, from billy_get_organization.", required: true };
type Line = { product: string; text?: string; quantity: number; price: number };

function id(a: Args, key: string) {
  if (!ID.test(String(a[key]))) throw new Error(`"${key}" must be a Billy id, letters and digits only`);
  return a[key] as string;
}

const created = (key: string) => (b: unknown) => ({ id: ((b as Record<string, { id?: string }[]>)[key] ?? [])[0]?.id });

export const WRITES: WriteTool[] = [
  {
    name: "billy_create_contact",
    description: "Add a customer. It can be edited or deleted again.",
    inputs: {
      organization: ORG,
      name: { type: "string", description: "Customer name.", required: true },
      country: { type: "string", description: "Two-letter country code, DK if left out." },
    },
    method: "POST",
    path: () => "contacts",
    body: (a) => {
      const country = (a.country as string | undefined) ?? "DK";
      if (!/^[A-Z]{2}$/.test(country)) throw new Error(`"country" must be a two-letter code such as DK`);
      return { contact: { organizationId: id(a, "organization"), type: "company", name: a.name, countryId: country, isCustomer: true } };
    },
    shape: created("contacts"),
  },
  {
    name: "billy_create_draft_invoice",
    description: "Make a draft sales invoice. It is not approved or sent, so it can be changed or deleted.",
    inputs: {
      organization: ORG,
      contact: { type: "string", description: "Contact id, from billy_list_contacts.", required: true },
      date: { type: "string", description: "Invoice date, YYYY-MM-DD.", required: true },
      termsDays: { type: "integer", description: "Days to pay, 8 if left out.", max: 365 },
      lines: {
        type: "list",
        description: "Invoice lines.",
        required: true,
        max: 50,
        items: {
          product: { type: "string", description: "Product id, from billy_list_products.", required: true },
          text: { type: "string", description: "Text under the product name." },
          quantity: { type: "number", description: "How many.", required: true },
          price: { type: "number", description: "Unit price in DKK, as the company's tax mode says.", required: true },
        },
      },
    },
    method: "POST",
    path: () => "invoices",
    body: (a) => {
      if (!DATE.test(String(a.date))) throw new Error(`"date" must look like 2026-12-31`);
      const lines = (a.lines as Line[]).map((l) => {
        if (!ID.test(l.product)) throw new Error(`"product" must be a Billy id, letters and digits only`);
        return { productId: l.product, ...(l.text ? { description: l.text } : {}), quantity: l.quantity, unitPrice: l.price };
      });
      return {
        invoice: {
          organizationId: id(a, "organization"),
          contactId: id(a, "contact"),
          entryDate: a.date,
          paymentTermsDays: (a.termsDays as number | undefined) ?? 8,
          currencyId: "DKK",
          state: "draft",
          lines,
        },
      };
    },
    shape: created("invoices"),
  },
];

const BASE = "https://api.billysbilling.com/v2";
const token = (env: Record<string, string | undefined>) => need(env, ["BILLY_ACCESS_TOKEN"]).BILLY_ACCESS_TOKEN!;

export function connectSend(env: Record<string, string | undefined>, fetcher?: Fetch): Send {
  return (method, path, body) => makeSend(BASE, () => ({ "x-access-token": token(env) }), fetcher)(method, path, body);
}

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => makeGet(BASE, () => ({ "x-access-token": token(env) }), fetcher)(path);
}
