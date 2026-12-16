// Jira and Confluence tools, through Jira's REST API v3 and Confluence's REST API on the company's Atlassian Cloud site. The connector
// signs in as a bot user with an API token (Basic email:token). Issue keys and page ids are checked before they go in a path. TOOLS are
// listed under `read` in connector.yaml and WRITES under `write`: they create an issue or a comment, and stay off until JIRA_WRITES is on.
import { makeGet, makeSend, need, query, type Fetch, type Get, type Send } from "../../_lib/http.mts";
import type { Args, ReadTool } from "../../_lib/server.mts";
import type { WriteTool } from "../../_lib/write.mts";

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

const doc = (text: string) => ({ type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

function project(a: Args): string {
  if (typeof a.project !== "string" || !/^[A-Z][A-Z0-9_]{0,9}$/.test(a.project)) throw new Error(`"project" must be a project key such as SHOP`);
  return a.project;
}

export const WRITES: WriteTool[] = [
  {
    name: "jira_create_issue",
    description: "Create an issue in a project. It can be closed or deleted again.",
    inputs: {
      project: { type: "string", description: "Project key, such as SHOP.", required: true },
      summary: { type: "string", description: "One-line title.", required: true },
      description: { type: "string", description: "Plain text description." },
      issuetype: { type: "string", description: "Issue type name, Task if left out." },
    },
    method: "POST",
    path: () => "rest/api/3/issue",
    body: (a) => ({
      fields: {
        project: { key: project(a) },
        summary: a.summary,
        issuetype: { name: (a.issuetype as string | undefined) ?? "Task" },
        ...(a.description ? { description: doc(a.description as string) } : {}),
      },
    }),
    shape: (b) => ({ key: (b as { key?: string }).key }),
  },
  {
    name: "jira_add_comment",
    description: "Add a comment to an issue. It can be deleted again.",
    inputs: {
      key: { type: "string", description: "Issue key, such as SHOP-123.", required: true },
      text: { type: "string", description: "Plain text comment.", required: true },
    },
    method: "POST",
    path: (a) => `rest/api/3/issue/${key(a)}/comment`,
    body: (a) => ({ body: doc(a.text as string) }),
    shape: (b) => ({ id: (b as { id?: string }).id }),
  },
];

function site(env: Record<string, string | undefined>) {
  const v = need(env, ["ATLASSIAN_SITE", "ATLASSIAN_EMAIL", "ATLASSIAN_API_TOKEN"]);
  if (!/^[a-z0-9-]+$/.test(v.ATLASSIAN_SITE!)) throw new Error("ATLASSIAN_SITE must be the part before .atlassian.net");
  const basic = Buffer.from(`${v.ATLASSIAN_EMAIL}:${v.ATLASSIAN_API_TOKEN}`).toString("base64");
  return { base: `https://${v.ATLASSIAN_SITE}.atlassian.net`, headers: () => ({ authorization: `Basic ${basic}` }) };
}

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => {
    const s = site(env);
    return makeGet(s.base, s.headers, fetcher)(path);
  };
}

export function connectSend(env: Record<string, string | undefined>, fetcher?: Fetch): Send {
  return (method, path, body) => {
    const s = site(env);
    return makeSend(s.base, s.headers, fetcher)(method, path, body);
  };
}
