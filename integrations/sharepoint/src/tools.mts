// SharePoint tools: read only, through Microsoft Graph, on the one site named in the Connect form. The app has Sites.Selected, so it only
// sees sites an admin granted it. The connector gets a token minted with client credentials (`factory token oauth`, see connector.yaml).
// File contents are not read here: Graph sends them from another host. Every tool here is listed under `read` in connector.yaml.
import { makeGet, need, query, type Fetch, type Get } from "../../_lib/http.mts";
import type { Args, ReadTool } from "../../_lib/server.mts";

const ID = /^[A-Za-z0-9!_.,-]{1,200}$/;

function id(a: Args, name: string): string {
  const value = a[name];
  if (typeof value !== "string" || !ID.test(value)) throw new Error(`"${name}" must be an id from an earlier answer`);
  return value;
}

const values = (body: unknown) => {
  const b = body as { value?: unknown[]; "@odata.nextLink"?: string };
  return b.value ? { items: b.value, ...(b["@odata.nextLink"] ? { more: true } : {}) } : body;
};

const TOP = { top: { type: "integer" as const, description: "Items, 20 if left out.", max: 200 } };

export const TOOLS: ReadTool[] = [
  { name: "sharepoint_get_site", description: "Show the site: its id, name and web address.", path: () => "", shape: (b) => b },
  {
    name: "sharepoint_list_lists",
    description: "List the site's lists and libraries.",
    inputs: TOP,
    path: (a) => query("lists", { $top: (a.top as number | undefined) ?? 20 }),
    shape: values,
  },
  {
    name: "sharepoint_list_items",
    description: "List items in one list, with their fields.",
    inputs: { list: { type: "string", description: "List id, from sharepoint_list_lists.", required: true }, ...TOP },
    path: (a) => query(`lists/${id(a, "list")}/items`, { expand: "fields", $top: (a.top as number | undefined) ?? 20 }),
    shape: values,
  },
  { name: "sharepoint_list_drives", description: "List the site's document libraries.", path: () => "drives", shape: values },
  {
    name: "sharepoint_list_files",
    description: "List files and folders in a library, at the top or in one folder.",
    inputs: {
      drive: { type: "string", description: "Library id, from sharepoint_list_drives.", required: true },
      folder: { type: "string", description: "Folder id; the top if left out." },
    },
    path: (a) => `/v1.0/drives/${id(a, "drive")}/${a.folder ? `items/${id(a, "folder")}` : "root"}/children`,
    shape: values,
  },
  {
    name: "sharepoint_list_pages",
    description: "List the site's pages.",
    inputs: TOP,
    path: (a) => query("pages", { $top: (a.top as number | undefined) ?? 20 }),
    shape: values,
  },
  {
    name: "sharepoint_get_page",
    description: "Get one page with its text.",
    inputs: { page: { type: "string", description: "Page id, from sharepoint_list_pages.", required: true } },
    path: (a) => `pages/${id(a, "page")}/microsoft.graph.sitePage?$expand=canvasLayout`,
  },
];

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => {
    const v = need(env, ["SP_SITE", "GRAPH_TOKEN"]);
    const [host, site] = v.SP_SITE!.split(":");
    if (!host || !/^[a-z0-9-]+\.sharepoint\.com$/.test(host) || !site || !/^\/sites\/[A-Za-z0-9_-]+$/.test(site)) {
      throw new Error("SP_SITE must look like contoso.sharepoint.com:/sites/factory-test");
    }
    const base = `https://graph.microsoft.com/v1.0/sites/${host}:${site}:`;
    return makeGet(
      "https://graph.microsoft.com",
      () => ({ authorization: `Bearer ${v.GRAPH_TOKEN}` }),
      fetcher,
    )(path.startsWith("/") ? path : path ? `${base}/${path}` : base);
  };
}
