// ServiceNow tools, through the Table API on the company's own instance. The connector gets a token minted with OAuth client credentials
// (`factory token oauth`, see connector.yaml) and the instance name as a setting. Only the tables below can be used, never any table by
// name. TOOLS are listed under `read` in connector.yaml and WRITES under `write`: they open an incident or add a work note to one, and
// stay off until SN_WRITES is on.
import { makeGet, makeSend, need, query, type Fetch, type Get, type Send } from "../../_lib/http.mts";
import type { Args, Input, ReadTool } from "../../_lib/server.mts";
import type { WriteTool } from "../../_lib/write.mts";

const PAGE: Record<string, Input> = {
  query: { type: "string", description: "Encoded query, such as active=true^priority=1." },
  limit: { type: "integer", description: "Records per page, 20 if left out.", max: 1000 },
  offset: { type: "integer", description: "Records to skip, for the next page." },
  fields: { type: "string", description: "Fields to return, comma separated, such as number,short_description,state." },
};

const items = (body: unknown) => ({ items: (body as { result?: unknown[] }).result ?? [] });

const listOf = (name: string, what: string, table: string): ReadTool => ({
  name,
  description: `List ${what}.`,
  inputs: PAGE,
  path: (a) =>
    query(`api/now/table/${table}`, {
      sysparm_query: a.query as string,
      sysparm_limit: (a.limit as number | undefined) ?? 20,
      sysparm_offset: a.offset as number,
      sysparm_fields: a.fields as string,
      sysparm_display_value: "true",
      sysparm_exclude_reference_link: "true",
    }),
  shape: items,
});

export const TOOLS: ReadTool[] = [
  listOf("sn_list_incidents", "incidents", "incident"),
  {
    name: "sn_get_incident",
    description: "Get one incident by its number, such as INC0010001.",
    inputs: { number: { type: "string", description: "Incident number.", required: true } },
    path: (a) => {
      if (typeof a.number !== "string" || !/^INC\d{5,12}$/.test(a.number)) throw new Error(`"number" must look like INC0010001`);
      return query("api/now/table/incident", {
        sysparm_query: `number=${a.number}`,
        sysparm_limit: 1,
        sysparm_display_value: "true",
        sysparm_exclude_reference_link: "true",
      });
    },
    shape: (b) => (b as { result?: unknown[] }).result?.[0] ?? "no incident with that number",
  },
  listOf("sn_list_changes", "change requests", "change_request"),
  listOf("sn_list_problems", "problems", "problem"),
  listOf("sn_list_config_items", "configuration items (CMDB)", "cmdb_ci"),
  listOf("sn_list_knowledge", "knowledge articles", "kb_knowledge"),
];

function sysId(a: Args): string {
  if (typeof a.sys_id !== "string" || !/^[0-9a-f]{32}$/.test(a.sys_id)) throw new Error(`"sys_id" must be the 32-character id of the incident`);
  return a.sys_id;
}

const LEVEL = (what: string): Input => ({ type: "integer", description: `${what}: 1 high, 2 medium, 3 low. 3 if left out.`, max: 3 });
const result = (b: unknown) => {
  const { number, sys_id } = (b as { result?: { number?: string; sys_id?: string } }).result ?? {};
  return { number, sys_id };
};

export const WRITES: WriteTool[] = [
  {
    name: "sn_create_incident",
    description: "Open an incident. It can be edited or cancelled again.",
    inputs: {
      short_description: { type: "string", description: "One-line title.", required: true },
      description: { type: "string", description: "Plain text details." },
      urgency: LEVEL("Urgency"),
      impact: LEVEL("Impact"),
    },
    method: "POST",
    path: () => "api/now/table/incident",
    body: (a) => ({
      short_description: a.short_description,
      ...(a.description ? { description: a.description } : {}),
      urgency: String((a.urgency as number | undefined) || 3),
      impact: String((a.impact as number | undefined) || 3),
    }),
    shape: result,
  },
  {
    name: "sn_add_work_note",
    description: "Add a work note to an incident. Only people who work the incident see it.",
    inputs: {
      sys_id: { type: "string", description: "The incident's sys_id, from sn_get_incident.", required: true },
      text: { type: "string", description: "Plain text note.", required: true },
    },
    method: "PATCH",
    path: (a) => `api/now/table/incident/${sysId(a)}`,
    body: (a) => ({ work_notes: a.text }),
    shape: result,
    updates: true,
  },
];

function instance(env: Record<string, string | undefined>) {
  const v = need(env, ["SN_INSTANCE", "SN_TOKEN"]);
  if (!/^[a-z0-9-]+$/.test(v.SN_INSTANCE!)) throw new Error("SN_INSTANCE must be the part before .service-now.com");
  return { base: `https://${v.SN_INSTANCE}.service-now.com`, headers: () => ({ authorization: `Bearer ${v.SN_TOKEN}` }) };
}

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => {
    const i = instance(env);
    return makeGet(i.base, i.headers, fetcher)(path);
  };
}

export function connectSend(env: Record<string, string | undefined>, fetcher?: Fetch): Send {
  return (method, path, body) => {
    const i = instance(env);
    return makeSend(i.base, i.headers, fetcher)(method, path, body);
  };
}
