// ServiceNow tools: read only, through the Table API on the company's own instance. The connector gets a token minted with OAuth client
// credentials (`factory token oauth`, see connector.yaml) and the instance name as a setting. Only the tables below can be read, never
// any table by name. Every tool here is listed under `read` in connector.yaml.
import { makeGet, need, query, type Fetch, type Get } from "../../_lib/http.mts";
import type { Input, ReadTool } from "../../_lib/server.mts";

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

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => {
    const v = need(env, ["SN_INSTANCE", "SN_TOKEN"]);
    if (!/^[a-z0-9-]+$/.test(v.SN_INSTANCE!)) throw new Error("SN_INSTANCE must be the part before .service-now.com");
    return makeGet(`https://${v.SN_INSTANCE}.service-now.com`, () => ({ authorization: `Bearer ${v.SN_TOKEN}` }), fetcher)(path);
  };
}
