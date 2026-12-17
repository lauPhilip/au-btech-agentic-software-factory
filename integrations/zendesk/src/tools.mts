// Zendesk tools: read only, through the Support API of one account. The connector gets a 30-minute token with scope read, which the
// Wizard swaps for an OAuth client's ID and secret (`factory token oauth`, see connector.yaml). Ticket text comes from customers, so it is
// tagged untrusted input. Every tool here is listed under `read` in connector.yaml.
import { makeGet, need, query, type Fetch, type Get } from "../../_lib/http.mts";
import type { Args, Input, ReadTool } from "../../_lib/server.mts";

const CURSOR: Record<string, Input> = {
  size: { type: "integer", description: "Items per page, 20 if left out.", max: 100 },
  after: { type: "string", description: "The after cursor from the last page." },
};
const ID: Record<string, Input> = { id: { type: "integer", description: "Ticket id.", required: true } };

const cursor = (path: string, a: Args) => query(path, { "page[size]": (a.size as number | undefined) ?? 20, "page[after]": a.after as string });

const listOf = (name: string, what: string, path: string): ReadTool => ({
  name,
  description: `List ${what}.`,
  inputs: CURSOR,
  path: (a) => cursor(path, a),
});

export const TOOLS: ReadTool[] = [
  { name: "zendesk_who_am_i", description: "Show the user the token acts as.", path: () => "users/me.json" },
  listOf("zendesk_list_tickets", "tickets", "tickets.json"),
  { name: "zendesk_get_ticket", description: "Get one ticket.", inputs: ID, path: (a) => `tickets/${a.id as number}.json` },
  {
    name: "zendesk_list_ticket_comments",
    description: "List the comments on one ticket, oldest first.",
    inputs: { ...ID, ...CURSOR },
    path: (a) => cursor(`tickets/${a.id as number}/comments.json`, a),
  },
  {
    name: "zendesk_search",
    description: "Search tickets, users and organizations.",
    inputs: {
      query: { type: "string", description: "Zendesk search, such as type:ticket status:open.", required: true },
      page: { type: "integer", description: "Page to read, from 1." },
    },
    path: (a) => query("search.json", { query: a.query as string, page: a.page as number, per_page: 20 }),
  },
  listOf("zendesk_list_users", "users (agents and customers)", "users.json"),
  listOf("zendesk_list_organizations", "organizations", "organizations.json"),
];

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => {
    const v = need(env, ["ZENDESK_SUBDOMAIN", "ZENDESK_TOKEN"]);
    if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(v.ZENDESK_SUBDOMAIN!)) throw new Error("ZENDESK_SUBDOMAIN must be the part before .zendesk.com");
    const base = `https://${v.ZENDESK_SUBDOMAIN}.zendesk.com/api/v2`;
    return makeGet(base, () => ({ authorization: `Bearer ${v.ZENDESK_TOKEN}` }), fetcher)(path);
  };
}
