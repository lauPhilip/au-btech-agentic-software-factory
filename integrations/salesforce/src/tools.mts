// Salesforce tools: read only, through the REST API and SOQL. The connector gets a token minted with the client credentials flow of an
// external client app (`factory token oauth`, see connector.yaml) and the org's My Domain host as a setting. A query must start with
// SELECT, and object names and record ids are checked before they go in a path. Every tool here is listed under `read` in connector.yaml.
import { makeGet, need, query, type Fetch, type Get } from "../../_lib/http.mts";
import type { Args, ReadTool } from "../../_lib/server.mts";

const plain = (record: unknown) => Object.fromEntries(Object.entries(record as object).filter(([k]) => k !== "attributes"));

const NAME = /^[A-Za-z][A-Za-z0-9_]{0,79}$/;
const ID = /^[A-Za-z0-9]{15}([A-Za-z0-9]{3})?$/;

function object(a: Args): string {
  if (typeof a.object !== "string" || !NAME.test(a.object)) throw new Error(`"object" must be an API name such as Account or Invoice__c`);
  return a.object;
}

function soql(a: Args): string {
  const q = String(a.soql ?? "").trim();
  if (!/^select\s/i.test(q)) throw new Error(`"soql" must be a SELECT query`);
  return q;
}

const records = (body: unknown) => {
  const b = body as { records?: { attributes?: unknown }[]; totalSize?: number; done?: boolean };
  return { total: b.totalSize, items: (b.records ?? []).map(plain), ...(b.done === false ? { more: true } : {}) };
};

export const TOOLS: ReadTool[] = [
  {
    name: "sf_list_objects",
    description: "List the objects (tables) in this org that the user can query.",
    path: () => "sobjects",
    shape: (b) =>
      ((b as { sobjects?: { name: string; label: string; queryable: boolean; custom: boolean }[] }).sobjects ?? [])
        .filter((o) => o.queryable)
        .map(({ name, label, custom }) => ({ name, label, custom })),
  },
  {
    name: "sf_describe_object",
    description: "Show one object's fields: name, label and type.",
    inputs: { object: { type: "string", description: "API name, such as Account.", required: true } },
    path: (a) => `sobjects/${object(a)}/describe`,
    shape: (b) => ((b as { fields?: { name: string; label: string; type: string }[] }).fields ?? []).map(({ name, label, type }) => ({ name, label, type })),
  },
  {
    name: "sf_query",
    description: "Run a SOQL SELECT query, such as SELECT Id, Name FROM Account LIMIT 20.",
    inputs: { soql: { type: "string", description: "A SOQL query that starts with SELECT.", required: true } },
    path: (a) => query("query", { q: soql(a) }),
    shape: records,
  },
  {
    name: "sf_get_record",
    description: "Get one record by object and id.",
    inputs: {
      object: { type: "string", description: "API name, such as Opportunity.", required: true },
      id: { type: "string", description: "Record id (15 or 18 characters).", required: true },
    },
    path: (a) => {
      if (typeof a.id !== "string" || !ID.test(a.id)) throw new Error(`"id" must be a 15 or 18 character record id`);
      return `sobjects/${object(a)}/${a.id}`;
    },
    shape: plain,
  },
];

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => {
    const v = need(env, ["SF_DOMAIN", "SF_API_VERSION", "SF_TOKEN"]);
    if (!/^v\d+\.\d$/.test(v.SF_API_VERSION!)) throw new Error("SF_API_VERSION must look like v62.0");
    return makeGet(`https://${v.SF_DOMAIN}/services/data/${v.SF_API_VERSION}`, () => ({ authorization: `Bearer ${v.SF_TOKEN}` }), fetcher)(path);
  };
}
