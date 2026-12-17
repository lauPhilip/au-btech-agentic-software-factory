// Shopify tools, through the GraphQL Admin API of one store. Each tool holds a fixed query or mutation; the agent only gives variables.
// The connector gets a token that the Wizard swaps for the app's client ID and secret (`factory token oauth`, see connector.yaml).
// TOOLS are listed under `read` in connector.yaml and WRITES under `write`: a customer or a draft order (no charge, no mail), off until
// SHOPIFY_WRITES is on.
import { makeGet, makeSend, need, type Fetch, type Get, type Send } from "../../_lib/http.mts";
import type { Args, Input, ReadTool } from "../../_lib/server.mts";
import type { WriteTool } from "../../_lib/write.mts";

const VERSION = "2026-10";
const PAGE: Record<string, Input> = {
  first: { type: "integer", description: "Items per page, 20 if left out.", max: 250 },
  after: { type: "string", description: "The next cursor from the last page." },
  query: { type: "string", description: "Shopify search, such as status:active or created_at:>2026-01-01." },
};
const MONEY = "{ shopMoney { amount currencyCode } }";
const FIELDS: Record<string, string> = {
  products: "id title handle status vendor productType totalInventory updatedAt",
  orders: `id name createdAt displayFinancialStatus displayFulfillmentStatus totalPriceSet ${MONEY}`,
  customers: "id displayName defaultEmailAddress { emailAddress } numberOfOrders amountSpent { amount currencyCode } createdAt",
};

function data(body: unknown): Record<string, unknown> {
  const b = body as { data?: Record<string, unknown>; errors?: { message?: string }[] };
  if (b.errors?.length) throw new Error(`Shopify said: ${b.errors.map((e) => e.message).join("; ")}`);
  return b.data ?? {};
}

function connection(body: unknown): unknown {
  const [list] = Object.values(data(body)) as { nodes?: unknown[]; pageInfo?: { hasNextPage?: boolean; endCursor?: string } }[];
  return list?.pageInfo?.hasNextPage ? { items: list.nodes, next: list.pageInfo.endCursor } : { items: list?.nodes ?? [] };
}

function gid(value: unknown, type: string): string {
  const text = String(value);
  if (/^\d{1,20}$/.test(text)) return `gid://shopify/${type}/${text}`;
  if (new RegExp(`^gid://shopify/${type}/\\d{1,20}$`).test(text)) return text;
  throw new Error(`"id" must be the ${type.toLowerCase()}'s id, such as 123 or gid://shopify/${type}/123`);
}

const listOf = (name: string, what: string, field: string, extra = ""): ReadTool => ({
  name,
  description: `List ${what}.`,
  inputs: PAGE,
  path: () => "graphql.json",
  body: (a: Args) => ({
    query: `query($first: Int!, $after: String, $query: String) { ${field}(first: $first, after: $after, query: $query${extra}) { nodes { ${FIELDS[field]} } pageInfo { hasNextPage endCursor } } }`,
    variables: { first: (a.first as number | undefined) ?? 20, after: a.after ?? null, query: a.query ?? null },
  }),
  shape: connection,
});

const getOne = (name: string, what: string, type: string, fields: string): ReadTool => ({
  name,
  description: `Get one ${what}.`,
  inputs: { id: { type: "string", description: `${type} id, such as 123 or gid://shopify/${type}/123.`, required: true } },
  path: () => "graphql.json",
  body: (a: Args) => ({ query: `query($id: ID!) { ${type.toLowerCase()}(id: $id) { ${fields} } }`, variables: { id: gid(a.id, type) } }),
  shape: (b) => Object.values(data(b))[0] ?? null,
});

export const TOOLS: ReadTool[] = [
  {
    name: "shopify_get_shop",
    description: "Get the shop: name, domain, currency and plan.",
    path: () => "graphql.json",
    body: () => ({ query: "{ shop { name myshopifyDomain currencyCode plan { displayName } } }" }),
    shape: (b) => data(b).shop,
  },
  listOf("shopify_list_products", "products", "products"),
  getOne(
    "shopify_get_product",
    "product with its variants",
    "Product",
    `${FIELDS.products} variants(first: 50) { nodes { id sku title price inventoryQuantity } }`,
  ),
  listOf("shopify_list_orders", "orders, newest first", "orders", ", sortKey: CREATED_AT, reverse: true"),
  getOne(
    "shopify_get_order",
    "order with its lines",
    "Order",
    `${FIELDS.orders} customer { id displayName } lineItems(first: 50) { nodes { name sku quantity } }`,
  ),
  listOf("shopify_list_customers", "customers", "customers"),
  {
    name: "shopify_list_locations",
    description: "List the store's locations (shops and warehouses).",
    path: () => "graphql.json",
    body: () => ({ query: "{ locations(first: 50) { nodes { id name isActive } pageInfo { hasNextPage endCursor } } }" }),
    shape: connection,
  },
];

type Line = { title: string; quantity: number; price: number };

function made(body: unknown, field: string, key: string) {
  const out = data(body)[field] as Record<string, unknown> & { userErrors?: { field?: string[]; message?: string }[] };
  if (out?.userErrors?.length) throw new Error(`Shopify said: ${out.userErrors.map((e) => e.message).join("; ")}`);
  return out?.[key] ?? null;
}

export const WRITES: WriteTool[] = [
  {
    name: "shopify_create_customer",
    description: "Add a customer. No mail is sent, and the customer can be edited or deleted again.",
    inputs: {
      email: { type: "string", description: "Email address.", required: true },
      firstName: { type: "string", description: "First name." },
      lastName: { type: "string", description: "Last name." },
    },
    method: "POST",
    path: () => "graphql.json",
    body: (a) => ({
      query: "mutation($input: CustomerInput!) { customerCreate(input: $input) { customer { id email } userErrors { field message } } }",
      variables: { input: { email: a.email, firstName: a.firstName ?? null, lastName: a.lastName ?? null } },
    }),
    shape: (b) => made(b, "customerCreate", "customer"),
  },
  {
    name: "shopify_create_draft_order",
    description: "Make a draft order with custom lines. It charges nothing and sends no mail, and it can be deleted.",
    inputs: {
      customer: { type: "string", description: "Customer id, such as 123 or gid://shopify/Customer/123.", required: true },
      note: { type: "string", description: "Note on the draft order." },
      lines: {
        type: "list",
        description: "Order lines.",
        required: true,
        max: 50,
        items: {
          title: { type: "string", description: "What is sold.", required: true },
          quantity: { type: "integer", description: "How many.", required: true },
          price: { type: "number", description: "Unit price in the store's currency.", required: true },
        },
      },
    },
    method: "POST",
    path: () => "graphql.json",
    body: (a) => ({
      query: "mutation($input: DraftOrderInput!) { draftOrderCreate(input: $input) { draftOrder { id name status } userErrors { field message } } }",
      variables: {
        input: {
          purchasingEntity: { customerId: gid(a.customer, "Customer") },
          note: a.note ?? null,
          lineItems: (a.lines as Line[]).map((l) => ({ title: l.title, quantity: l.quantity, originalUnitPrice: l.price })),
        },
      },
    }),
    shape: (b) => made(b, "draftOrderCreate", "draftOrder"),
  },
];

function store(env: Record<string, string | undefined>) {
  const v = need(env, ["SHOPIFY_STORE", "SHOPIFY_TOKEN"]);
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(v.SHOPIFY_STORE!)) throw new Error("SHOPIFY_STORE must be the part before .myshopify.com");
  return { base: `https://${v.SHOPIFY_STORE}.myshopify.com/admin/api/${VERSION}`, headers: () => ({ "x-shopify-access-token": v.SHOPIFY_TOKEN! }) };
}

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path, body) => {
    const s = store(env);
    return makeGet(s.base, s.headers, fetcher)(path, body);
  };
}

export function connectSend(env: Record<string, string | undefined>, fetcher?: Fetch): Send {
  return (method, path, body) => {
    const s = store(env);
    return makeSend(s.base, s.headers, fetcher)(method, path, body);
  };
}
