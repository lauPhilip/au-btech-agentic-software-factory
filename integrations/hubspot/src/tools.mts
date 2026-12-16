// HubSpot tools: read only, through the CRM API v3 at api.hubapi.com. The connector sends a service key from the Connect form, made with
// only CRM read scopes. Lists page with HubSpot's `after` cursor. Every tool here is listed under `read` in connector.yaml.
import { makeGet, need, query, type Fetch, type Get } from "../../_lib/http.mts";
import type { Args, Input, ReadTool } from "../../_lib/server.mts";

const TYPES = ["contacts", "companies", "deals", "tickets"];

const PAGE: Record<string, Input> = {
  limit: { type: "integer", description: "Items per page, 20 if left out.", max: 100 },
  after: { type: "string", description: "The cursor from the last page's next, for the next page." },
  properties: { type: "string", description: "Properties to return, comma separated, such as email,firstname." },
};

function type(a: Args): string {
  if (typeof a.type !== "string" || !TYPES.includes(a.type)) throw new Error(`"type" must be one of ${TYPES.join(", ")}`);
  return a.type;
}

const results = (body: unknown) => {
  const b = body as { results?: unknown[]; paging?: { next?: { after?: string } } };
  return { items: b.results ?? [], ...(b.paging?.next?.after ? { next: b.paging.next.after } : {}) };
};

const listOf = (what: string): ReadTool => ({
  name: `hubspot_list_${what}`,
  description: `List ${what}.`,
  inputs: PAGE,
  path: (a) => query(`crm/v3/objects/${what}`, { limit: (a.limit as number | undefined) ?? 20, after: a.after as string, properties: a.properties as string }),
  shape: results,
});

export const TOOLS: ReadTool[] = [
  ...TYPES.map(listOf),
  {
    name: "hubspot_get_object",
    description: "Get one contact, company, deal or ticket by id.",
    inputs: {
      type: { type: "string", description: `One of ${TYPES.join(", ")}.`, required: true },
      id: { type: "string", description: "The record id.", required: true },
      properties: PAGE.properties!,
    },
    path: (a) => {
      if (typeof a.id !== "string" || !/^\d{1,20}$/.test(a.id)) throw new Error(`"id" must be a number`);
      return query(`crm/v3/objects/${type(a)}/${a.id}`, { properties: a.properties as string });
    },
  },
  {
    name: "hubspot_list_properties",
    description: "List the properties (fields) of contacts, companies, deals or tickets.",
    inputs: { type: { type: "string", description: `One of ${TYPES.join(", ")}.`, required: true } },
    path: (a) => `crm/v3/properties/${type(a)}`,
    shape: (b) => ((b as { results?: { name: string; label: string; type: string }[] }).results ?? []).map(({ name, label, type }) => ({ name, label, type })),
  },
];

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => {
    const v = need(env, ["HUBSPOT_SERVICE_KEY"]);
    return makeGet("https://api.hubapi.com", () => ({ authorization: `Bearer ${v.HUBSPOT_SERVICE_KEY}` }), fetcher)(path);
  };
}
