// HubSpot tools, through the CRM API v3 at api.hubapi.com. The connector sends a service key from the Connect form. Lists page with
// HubSpot's `after` cursor. TOOLS are listed under `read` in connector.yaml and WRITES under `write`: they add a contact or move a deal
// to another stage, and stay off until HUBSPOT_WRITES is on. The key needs the matching write scopes only if writes are used.
import { makeGet, makeSend, need, query, type Fetch, type Get, type Send } from "../../_lib/http.mts";
import type { Args, Input, ReadTool } from "../../_lib/server.mts";
import type { WriteTool } from "../../_lib/write.mts";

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

const record = (b: unknown) => {
  const { id, properties } = b as { id?: string; properties?: Record<string, unknown> };
  return { id, properties };
};

export const WRITES: WriteTool[] = [
  {
    name: "hubspot_create_contact",
    description: "Add a contact. It can be edited or deleted again.",
    inputs: {
      email: { type: "string", description: "Email address.", required: true },
      firstname: { type: "string", description: "First name." },
      lastname: { type: "string", description: "Last name." },
    },
    method: "POST",
    path: () => "crm/v3/objects/contacts",
    body: (a) => {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email as string)) throw new Error(`"email" must be an email address`);
      return { properties: Object.fromEntries(["email", "firstname", "lastname"].filter((k) => a[k]).map((k) => [k, a[k]])) };
    },
    shape: record,
  },
  {
    name: "hubspot_update_deal_stage",
    description: "Move a deal to another stage of its pipeline. It can be moved back.",
    inputs: {
      id: { type: "string", description: "The deal id.", required: true },
      stage: { type: "string", description: "The stage's internal id, such as appointmentscheduled. See hubspot_list_properties for deals.", required: true },
    },
    method: "PATCH",
    path: (a) => {
      if (!/^\d{1,20}$/.test(a.id as string)) throw new Error(`"id" must be a number`);
      return `crm/v3/objects/deals/${a.id as string}`;
    },
    body: (a) => {
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(a.stage as string)) throw new Error(`"stage" must be a stage id`);
      return { properties: { dealstage: a.stage } };
    },
    shape: record,
    updates: true,
  },
];

const portal = (env: Record<string, string | undefined>) => {
  const v = need(env, ["HUBSPOT_SERVICE_KEY"]);
  return () => ({ authorization: `Bearer ${v.HUBSPOT_SERVICE_KEY}` });
};

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => makeGet("https://api.hubapi.com", portal(env), fetcher)(path);
}

export function connectSend(env: Record<string, string | undefined>, fetcher?: Fetch): Send {
  return (method, path, body) => makeSend("https://api.hubapi.com", portal(env), fetcher)(method, path, body);
}
