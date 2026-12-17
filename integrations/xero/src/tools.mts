// Xero tools: read only, through the Accounting API at api.xero.com for the one organisation the app is connected to. The connector gets
// a 30-minute token that the Wizard swaps for the app's client ID and secret, or for the refresh token from a browser sign-in
// (`factory token oauth`, see connector.yaml). After a browser sign-in Xero wants the organisation in a xero-tenant-id header: it is
// XERO_TENANT_ID, or else the first organisation GET /connections lists. Xero allows 60 calls a minute. Every tool is a `read` tool.
import { makeGet, need, query, type Fetch, type Get } from "../../_lib/http.mts";
import { guid } from "../../_lib/odata.mts";
import type { Input, ReadTool } from "../../_lib/server.mts";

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

export function connect(env: Record<string, string | undefined>, fetcher: Fetch = fetch): Get {
  let org: Promise<Record<string, string>> | undefined;
  return async (path) => {
    const { XERO_TOKEN: token } = need(env, ["XERO_TOKEN"]);
    org ??= env.XERO_TENANT_ID ? Promise.resolve({ "xero-tenant-id": env.XERO_TENANT_ID }) : tenant(token, fetcher);
    const headers = { authorization: `Bearer ${token}`, ...(await org) };
    return makeGet("https://api.xero.com/api.xro/2.0", () => headers, fetcher)(path);
  };
}
