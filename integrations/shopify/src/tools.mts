// Shopify tools: read only, through the GraphQL Admin API of one store. Each tool holds a fixed query; the agent only gives variables (page
// size, cursor, search text, id), and no tool holds a mutation. The connector gets a token that the Wizard swaps for the app's client ID
// and secret (`factory token oauth`, see connector.yaml). Every tool here is listed under `read` in connector.yaml.
import { makeGet, need, type Fetch, type Get } from "../../_lib/http.mts";
import type { Args, Input, ReadTool } from "../../_lib/server.mts";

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

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path, body) => {
    const v = need(env, ["SHOPIFY_STORE", "SHOPIFY_TOKEN"]);
    if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(v.SHOPIFY_STORE!)) throw new Error("SHOPIFY_STORE must be the part before .myshopify.com");
    const base = `https://${v.SHOPIFY_STORE}.myshopify.com/admin/api/${VERSION}`;
    return makeGet(base, () => ({ "x-shopify-access-token": v.SHOPIFY_TOKEN! }), fetcher)(path, body);
  };
}
