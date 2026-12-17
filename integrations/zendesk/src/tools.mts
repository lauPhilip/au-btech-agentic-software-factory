// Zendesk tools, through the Support API of one account. The connector gets a 30-minute token, which the Wizard swaps for an OAuth
// client's ID and secret (`factory token oauth`, see connector.yaml). Ticket text comes from customers, so it is tagged untrusted input.
// TOOLS are listed under `read` in connector.yaml and WRITES under `write`: a new ticket or an internal note, both private, so no mail goes
// to a customer. Writes stay off until ZENDESK_WRITES is on.
import { makeGet, makeSend, need, query, type Fetch, type Get, type Send } from "../../_lib/http.mts";
import type { Args, Input, ReadTool } from "../../_lib/server.mts";
import type { WriteTool } from "../../_lib/write.mts";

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

const PRIORITY = ["low", "normal", "high", "urgent"];
const created = (b: unknown) => {
  const t = (b as { ticket?: { id?: number; status?: string } }).ticket;
  return { id: t?.id, status: t?.status };
};

export const WRITES: WriteTool[] = [
  {
    name: "zendesk_create_ticket",
    description: "Open a ticket with a private first note. You are the requester, so no customer gets mail. It can be deleted again.",
    inputs: {
      subject: { type: "string", description: "Ticket subject.", required: true },
      text: { type: "string", description: "The first note, private.", required: true },
      priority: { type: "string", description: "low, normal, high or urgent." },
    },
    method: "POST",
    path: () => "tickets.json",
    body: (a) => {
      if (a.priority !== undefined && !PRIORITY.includes(a.priority as string)) throw new Error(`"priority" must be low, normal, high or urgent`);
      return { ticket: { subject: a.subject, comment: { body: a.text, public: false }, ...(a.priority ? { priority: a.priority } : {}) } };
    },
    shape: created,
  },
  {
    name: "zendesk_add_internal_note",
    description: "Add a private note to a ticket. Only agents see it; the customer gets no mail.",
    inputs: { ...ID, text: { type: "string", description: "The note.", required: true } },
    method: "PUT",
    path: (a) => `tickets/${a.id as number}.json`,
    body: (a) => ({ ticket: { comment: { body: a.text, public: false } } }),
    shape: created,
  },
];

function account(env: Record<string, string | undefined>) {
  const v = need(env, ["ZENDESK_SUBDOMAIN", "ZENDESK_TOKEN"]);
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(v.ZENDESK_SUBDOMAIN!)) throw new Error("ZENDESK_SUBDOMAIN must be the part before .zendesk.com");
  return { base: `https://${v.ZENDESK_SUBDOMAIN}.zendesk.com/api/v2`, headers: () => ({ authorization: `Bearer ${v.ZENDESK_TOKEN}` }) };
}

export function connect(env: Record<string, string | undefined>, fetcher?: Fetch): Get {
  return (path) => {
    const a = account(env);
    return makeGet(a.base, a.headers, fetcher)(path);
  };
}

export function connectSend(env: Record<string, string | undefined>, fetcher?: Fetch): Send {
  return (method, path, body) => {
    const a = account(env);
    return makeSend(a.base, a.headers, fetcher)(method, path, body);
  };
}
