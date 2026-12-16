// The e-conomic tools. READ_TOOLS read and change nothing, so they sit under `read` in connector.yaml. createServer can also serve
// write tools from integrations/_lib/write.mts, listed under `write`. Every name must be listed there; `npm run factory -- integrations
// verify economic` checks it.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { callWrite, listWrites, type Writes } from "../../_lib/write.mts";
import { itemPath, listPath, type Get } from "./api.mts";

type Read = { name: string; description: string; path: string; id?: "integer" | "string" };

export const READ_TOOLS: Read[] = [
  { name: "economic_get_agreement", description: "Show the agreement the tokens belong to: company, user and settings.", path: "/self" },
  { name: "economic_list_customers", description: "List customers.", path: "/customers" },
  { name: "economic_get_customer", description: "Get one customer by customer number.", path: "/customers", id: "integer" },
  { name: "economic_list_products", description: "List products.", path: "/products" },
  { name: "economic_get_product", description: "Get one product by product number.", path: "/products", id: "string" },
  { name: "economic_list_draft_invoices", description: "List draft invoices (not booked yet).", path: "/invoices/drafts" },
  { name: "economic_get_draft_invoice", description: "Get one draft invoice with its lines.", path: "/invoices/drafts", id: "integer" },
  { name: "economic_list_booked_invoices", description: "List booked invoices.", path: "/invoices/booked" },
  { name: "economic_get_booked_invoice", description: "Get one booked invoice with its lines.", path: "/invoices/booked", id: "integer" },
  { name: "economic_list_accounts", description: "List the chart of accounts.", path: "/accounts" },
  { name: "economic_list_journals", description: "List journals (daybooks).", path: "/journals" },
  { name: "economic_list_suppliers", description: "List suppliers.", path: "/suppliers" },
  { name: "economic_list_vat_accounts", description: "List VAT codes and their accounts.", path: "/vat-accounts" },
  { name: "economic_list_payment_terms", description: "List payment terms.", path: "/payment-terms" },
  { name: "economic_list_accounting_years", description: "List accounting years.", path: "/accounting-years" },
];

const LIST_INPUT = {
  type: "object" as const,
  properties: {
    page: { type: "integer", minimum: 0, description: "Page to read, from 0." },
    pageSize: { type: "integer", minimum: 1, maximum: 1000, description: "Items per page, 20 if left out." },
    filter: { type: "string", description: "e-conomic filter, such as name$like:acme or balance$gt:0." },
  },
};

const idInput = (type: "integer" | "string") => ({
  type: "object" as const,
  properties: { number: { type, description: "The number e-conomic shows for it." } },
  required: ["number"],
});

const isList = (tool: Read) => !tool.id && tool.path !== "/self";

function pathFor(tool: Read, args: Record<string, unknown>): string {
  if (tool.id) {
    const id = args.number;
    const ok = tool.id === "integer" ? Number.isInteger(id) : typeof id === "string" && id !== "";
    if (!ok) throw new Error(`${tool.name} needs "number" as ${tool.id === "integer" ? "a whole number" : "a text"}`);
    return itemPath(tool.path, id as string | number);
  }
  if (!isList(tool)) return tool.path;
  const { page, pageSize, filter } = args;
  for (const [key, value] of Object.entries({ page, pageSize })) {
    if (value !== undefined && !Number.isInteger(value)) throw new Error(`"${key}" must be a whole number`);
  }
  if (filter !== undefined && typeof filter !== "string") throw new Error(`"filter" must be a text`);
  return listPath(tool.path, { page: page as number, pageSize: pageSize as number, filter: filter as string });
}

const text = (value: unknown, isError = false) => ({
  content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value) }],
  isError,
});

export function createServer(get: Get, writes?: Writes): Server {
  const server = new Server({ name: "economic", version: "0.1.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: [
      ...READ_TOOLS.map((tool) => ({
        name: tool.name,
        description: `${tool.description} Reads only.`,
        inputSchema: tool.id ? idInput(tool.id) : isList(tool) ? LIST_INPUT : { type: "object" as const },
        annotations: { readOnlyHint: true, openWorldHint: true },
      })),
      ...listWrites(writes),
    ],
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const tool = READ_TOOLS.find((t) => t.name === request.params.name);
    if (!tool) return (await callWrite(writes, request.params.name, request.params.arguments ?? {})) ?? text(`unknown tool "${request.params.name}"`, true);
    try {
      return text(await get(pathFor(tool, request.params.arguments ?? {})));
    } catch (err) {
      return text((err as Error).message, true);
    }
  });
  return server;
}
