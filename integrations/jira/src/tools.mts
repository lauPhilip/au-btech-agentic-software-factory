// Jira and Confluence tools: read only, through Jira's REST API v3 and Confluence's REST API on the company's Atlassian Cloud site.
// The connector signs in as a bot user with an API token (Basic email:token). Issue keys and page ids are checked before they go in a
// path. Every tool here is listed under `read` in connector.yaml.
import { makeGet, need, query, type Fetch, type Get } from "../../_lib/http.mts";
import type { Args, ReadTool } from "../../_lib/server.mts";

const FIELDS = "summary,status,assignee,priority,issuetype,updated";

function key(a: Args): string {
  if (typeof a.key !== "string" || !/^[A-Z][A-Z0-9_]{0,9}-\d{1,9}$/.test(a.key)) throw new Error(`"key" must be an issue key such as SHOP-123`);
  return a.key;
}

export const TOOLS: ReadTool[] = [
  {
    name: "jira_list_projects",
    description: "List the Jira projects this user can see.",
    path: () => "rest/api/3/project/search?maxResults=50",
    shape: (b) => ((b as { values?: { key: string; name: string }[] }).values ?? []).map(({ key, name }) => ({ key, name })),
  },
  {
    name: "jira_search",
    description: "Find issues with JQL, such as project = SHOP AND status != Done ORDER BY updated DESC.",
    inputs: {
      jql: { type: "string", description: "A JQL query.", required: true },
      maxResults: { type: "integer", description: "Issues per page, 20 if left out.", max: 100 },
      nextPageToken: { type: "string", description: "The token from the last page, for the next page." },
    },
    path: (a) =>
      query("rest/api/3/search/jql", {
        jql: a.jql as string,
        maxResults: (a.maxResults as number | undefined) ?? 20,
        nextPageToken: a.nextPageToken as string,
        fields: FIELDS,
      }),
    shape: (b) => {
      const { issues = [], nextPageToken } = b as { issues?: { key: string; fields: unknown }[]; nextPageToken?: string };
      return { items: issues.map(({ key, fields }) => ({ key, ...(fields as object) })), ...(nextPageToken ? { nextPageToken } : {}) };
    },
  },
  {
    name: "jira_get_issue",
    description: "Get one issue with its description and comments.",
    inputs: { key: { type: "string", description: "Issue key, such as SHOP-123.", required: true } },
    path: (a) => query(`rest/api/3/issue/${key(a)}`, { fields: `${FIELDS},description,comment,labels` }),
  },
  {
    name: "confluence_search",
    description: 'Find Confluence pages with CQL, such as type = page AND text ~ "invoice".',
    inputs: {
      cql: { type: "string", description: "A CQL query.", required: true },
      limit: { type: "integer", description: "Results, 20 if left out.", max: 100 },
    },
    path: (a) => query("wiki/rest/api/search", { cql: a.cql as string, limit: (a.limit as number | undefined) ?? 20 }),
    shape: (b) =>
      ((b as { results?: { title?: string; content?: { id?: string }; excerpt?: string }[] }).results ?? []).map((r) => ({
        id: r.content?.id,
        title: r.title,
        excerpt: r.excerpt,
      })),
  },
  {
    name: "confluence_get_page",
    description: "Get one Confluence page with its body.",
    inputs: { id: { type: "string", description: "Page id, from confluence_search.", required: true } },
    path: (a) => {
      if (typeof a.id !== "string" || !/^\d{1,20}$/.test(a.id)) throw new Error(`"id" must be a page id (digits)`);
      return query(`wiki/api/v2/pages/${a.id}`, { "body-format": "storage" });
    },
  },
];

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => {
    const v = need(env, ["ATLASSIAN_SITE", "ATLASSIAN_EMAIL", "ATLASSIAN_API_TOKEN"]);
    if (!/^[a-z0-9-]+$/.test(v.ATLASSIAN_SITE!)) throw new Error("ATLASSIAN_SITE must be the part before .atlassian.net");
    const basic = Buffer.from(`${v.ATLASSIAN_EMAIL}:${v.ATLASSIAN_API_TOKEN}`).toString("base64");
    return makeGet(`https://${v.ATLASSIAN_SITE}.atlassian.net`, () => ({ authorization: `Basic ${basic}` }), fetcher)(path);
  };
}
