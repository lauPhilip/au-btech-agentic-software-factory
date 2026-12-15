// OData helpers shared by connectors for systems that speak it: Business Central, SAP S/4HANA, SAP Business One and Microsoft Graph.
// Paging inputs and query text, keys checked before they go in a path (so an id can never add a path or a query), and a page shape that
// works for OData v4 ("value") and v2 ("d.results").
import type { Args, Input } from "./server.mts";

export const PAGE: Record<string, Input> = {
  top: { type: "integer", description: "Items per page, 20 if left out.", max: 1000 },
  skip: { type: "integer", description: "Items to skip, for the next page." },
  filter: { type: "string", description: "OData filter, such as name eq 'Contoso'." },
};

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function odata(path: string, params: Record<string, string | number | undefined>): string {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return parts.length ? `${path}?${parts.join("&")}` : path;
}

export function list(path: string, args: Args, extra: Record<string, string | number | undefined> = {}): string {
  return odata(path, {
    $top: (args.top as number | undefined) ?? 20,
    $skip: args.skip as number | undefined,
    $filter: args.filter as string | undefined,
    ...extra,
  });
}

export function guid(value: unknown, name = "id"): string {
  if (typeof value !== "string" || !GUID.test(value)) throw new Error(`"${name}" must be an id like 00000000-0000-0000-0000-000000000000`);
  return value;
}

export function quoted(value: unknown, name = "id"): string {
  if (typeof value !== "string" || value === "" || value.length > 80) throw new Error(`"${name}" must be a text of at most 80 characters`);
  return `'${encodeURIComponent(value.replaceAll("'", "''"))}'`;
}

export function page(body: unknown): unknown {
  const b = (body ?? {}) as { value?: unknown[]; d?: { results?: unknown[]; __next?: string }; "@odata.nextLink"?: string };
  const items = b.value ?? b.d?.results;
  if (!items) return (b.d as unknown) ?? body;
  const next = b["@odata.nextLink"] ?? b.d?.__next;
  return next ? { items, more: true } : { items };
}
