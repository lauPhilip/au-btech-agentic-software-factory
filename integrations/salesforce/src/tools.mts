// Salesforce tools, through the REST API and SOQL. The connector gets a token minted with the client credentials flow of an external
// client app (`factory token oauth`, see connector.yaml) and the org's My Domain host as a setting. A query must start with SELECT, and
// object names and record ids are checked before they go in a path. TOOLS are listed under `read` in connector.yaml and WRITES under
// `write`: they open a case or move an opportunity to another stage, and stay off until SF_WRITES is on.
import { makeGet, makeSend, need, query, type Fetch, type Get, type Send } from "../../_lib/http.mts";
import type { Args, ReadTool } from "../../_lib/server.mts";
import type { WriteTool } from "../../_lib/write.mts";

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

function recordId(a: Args, key: string): string {
  const id = a[key];
  if (typeof id !== "string" || !ID.test(id)) throw new Error(`"${key}" must be a 15 or 18 character record id`);
  return id;
}

export const WRITES: WriteTool[] = [
  {
    name: "sf_create_case",
    description: "Open a case. It can be edited or closed again.",
    inputs: {
      subject: { type: "string", description: "One-line subject.", required: true },
      description: { type: "string", description: "Plain text details." },
      account: { type: "string", description: "Account id to link the case to." },
    },
    method: "POST",
    path: () => "sobjects/Case",
    body: (a) => ({
      Subject: a.subject,
      ...(a.description ? { Description: a.description } : {}),
      ...(a.account ? { AccountId: recordId(a, "account") } : {}),
    }),
    shape: (b) => ({ id: (b as { id?: string }).id }),
  },
  {
    name: "sf_update_opportunity_stage",
    description: "Move an opportunity to another stage. It can be moved back.",
    inputs: {
      id: { type: "string", description: "Opportunity id.", required: true },
      stage: { type: "string", description: "Stage name as Salesforce shows it, such as Proposal/Price Quote.", required: true },
    },
    method: "PATCH",
    path: (a) => `sobjects/Opportunity/${recordId(a, "id")}`,
    body: (a) => {
      if (!/^[^\n]{1,255}$/.test(a.stage as string)) throw new Error(`"stage" must be one line`);
      return { StageName: a.stage };
    },
    shape: () => ({ updated: true }),
    updates: true,
  },
];

function org(env: Record<string, string | undefined>) {
  const v = need(env, ["SF_DOMAIN", "SF_API_VERSION", "SF_TOKEN"]);
  if (!/^v\d+\.\d$/.test(v.SF_API_VERSION!)) throw new Error("SF_API_VERSION must look like v62.0");
  return { base: `https://${v.SF_DOMAIN}/services/data/${v.SF_API_VERSION}`, headers: () => ({ authorization: `Bearer ${v.SF_TOKEN}` }) };
}

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => {
    const o = org(env);
    return makeGet(o.base, o.headers, fetcher)(path);
  };
}

export function connectSend(env: Record<string, string | undefined>, fetcher?: Fetch): Send {
  return (method, path, body) => {
    const o = org(env);
    return makeSend(o.base, o.headers, fetcher)(method, path, body);
  };
}
