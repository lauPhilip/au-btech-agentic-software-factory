// Xero tools, through the Accounting API at api.xero.com for the one organisation the app is connected to. The connector gets
// a 30-minute token that the Wizard swaps for the app's client ID and secret, or for the refresh token from a browser sign-in
// (`factory token oauth`, see connector.yaml). After a browser sign-in Xero wants the organisation in a xero-tenant-id header: it is
// XERO_TENANT_ID, or else the first organisation GET /connections lists. Xero allows 60 calls a minute. TOOLS are `read` tools and WRITES
// are `write` tools: a contact or a DRAFT invoice (never approved or sent), off until XERO_WRITES is on.
import { makeGet, makeSend, need, query, type Fetch, type Get, type Send } from "../../_lib/http.mts";
import { guid } from "../../_lib/odata.mts";
import type { Input, ReadTool } from "../../_lib/server.mts";
import type { WriteTool } from "../../_lib/write.mts";

const PAGE: Record<string, Input> = {
  page: { type: "integer", description: "Page to read, from 1." },
  pageSize: { type: "integer", description: "Items per page, 20 if left out.", max: 1000 },
  where: { type: "string", description: 'Xero filter, such as Status=="AUTHORISED".' },
};

const listOf = (name: string, what: string, path: string): ReadTool => ({
  name,
  description: `List ${what}.`,
  inputs: PAGE,
  path: (a) => query(path, { page: (a.page as number | undefined) ?? 1, pageSize: (a.pageSize as number | undefined) ?? 20, where: a.where as string }),
});

export const TOOLS: ReadTool[] = [
  { name: "xero_get_organisation", description: "Get the organisation: name, country, currency and year end.", path: () => "Organisation" },
  {
    name: "xero_list_accounts",
    description: "List the chart of accounts.",
    inputs: { where: PAGE.where! },
    path: (a) => query("Accounts", { where: a.where as string }),
  },
  listOf("xero_list_contacts", "contacts (customers and suppliers)", "Contacts"),
  listOf("xero_list_invoices", "invoices and bills", "Invoices"),
  {
    name: "xero_get_invoice",
    description: "Get one invoice or bill with its lines.",
    inputs: { id: { type: "string", description: "InvoiceID, from xero_list_invoices.", required: true } },
    path: (a) => `Invoices/${guid(a.id)}`,
  },
  listOf("xero_list_payments", "payments", "Payments"),
  listOf("xero_list_bank_transactions", "bank transactions (spend and receive money)", "BankTransactions"),
];

async function tenant(token: string, fetcher: Fetch): Promise<Record<string, string>> {
  const response = await fetcher("https://api.xero.com/connections", { headers: { accept: "application/json", authorization: `Bearer ${token}` } });
  const list = response.ok ? ((await response.json().catch(() => [])) as { tenantId?: string }[]) : [];
  const id = Array.isArray(list) ? list.find((t) => t.tenantId)?.tenantId : undefined;
  return id ? { "xero-tenant-id": id } : {};
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
type Line = { text: string; quantity: number; price: number; account: string };

export const WRITES: WriteTool[] = [
  {
    name: "xero_create_contact",
    description: "Add a contact (customer or supplier). It can be edited or archived again.",
    inputs: {
      name: { type: "string", description: "Contact name, unique in the organisation.", required: true },
      email: { type: "string", description: "Email address." },
    },
    method: "POST",
    path: () => "Contacts",
    body: (a) => ({ Contacts: [{ Name: a.name, ...(a.email ? { EmailAddress: a.email } : {}) }] }),
    shape: (b) => ({ id: (b as { Contacts?: { ContactID?: string }[] }).Contacts?.[0]?.ContactID }),
  },
  {
    name: "xero_create_draft_invoice",
    description: "Make a draft sales invoice. It is not approved or sent, so it can be changed or deleted.",
    inputs: {
      contact: { type: "string", description: "ContactID, from xero_list_contacts.", required: true },
      date: { type: "string", description: "Invoice date, YYYY-MM-DD.", required: true },
      due: { type: "string", description: "Due date, YYYY-MM-DD.", required: true },
      lines: {
        type: "list",
        description: "Invoice lines.",
        required: true,
        max: 50,
        items: {
          text: { type: "string", description: "What was sold.", required: true },
          quantity: { type: "number", description: "How many.", required: true },
          price: { type: "number", description: "Unit price without tax.", required: true },
          account: { type: "string", description: "Revenue account code, such as 200.", required: true },
        },
      },
    },
    method: "POST",
    path: () => "Invoices",
    body: (a) => {
      if (!DATE.test(String(a.date)) || !DATE.test(String(a.due))) throw new Error(`"date" and "due" must look like 2026-12-31`);
      const LineItems = (a.lines as Line[]).map((l) => ({ Description: l.text, Quantity: l.quantity, UnitAmount: l.price, AccountCode: l.account }));
      const invoice = { Type: "ACCREC", Contact: { ContactID: guid(a.contact, "contact") }, Date: a.date, DueDate: a.due, Status: "DRAFT" };
      return { Invoices: [{ ...invoice, LineAmountTypes: "Exclusive", LineItems }] };
    },
    shape: (b) => {
      const i = (b as { Invoices?: { InvoiceID?: string; InvoiceNumber?: string; Status?: string }[] }).Invoices?.[0];
      return { id: i?.InvoiceID, number: i?.InvoiceNumber, status: i?.Status };
    },
  },
];

const BASE = "https://api.xero.com/api.xro/2.0";

function headers(env: Record<string, string | undefined>, fetcher: Fetch) {
  let org: Promise<Record<string, string>> | undefined;
  return async () => {
    const { XERO_TOKEN: token } = need(env, ["XERO_TOKEN"]);
    org ??= env.XERO_TENANT_ID ? Promise.resolve({ "xero-tenant-id": env.XERO_TENANT_ID }) : tenant(token, fetcher);
    return { authorization: `Bearer ${token}`, ...(await org) };
  };
}

export function connect(env: Record<string, string | undefined>, fetcher: Fetch = fetch): Get {
  const h = headers(env, fetcher);
  return async (path) => {
    const fixed = await h();
    return makeGet(BASE, () => fixed, fetcher)(path);
  };
}

export function connectSend(env: Record<string, string | undefined>, fetcher: Fetch = fetch): Send {
  const h = headers(env, fetcher);
  return async (method, path, body) => {
    const fixed = await h();
    return makeSend(BASE, () => fixed, fetcher)(method, path, body);
  };
}
