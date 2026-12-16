// Unit tests for what every connector shares: the client and its one-origin rule (integrations/_lib/http.mts), the MCP server built from
// a tool table (server.mts), write tools behind their writes setting (write.mts), OData paging and keys (odata.mts), cookie sign-in (session.mts), and `factory token oauth` (src/token.ts). All calls go to fakes.
// New file because these are new modules used by every connector.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { makeGet, makeSend, need, origin, query, type Fetch } from "../integrations/_lib/http.mts";
import { readServer, type ReadTool } from "../integrations/_lib/server.mts";
import { writesOn, type WriteTool } from "../integrations/_lib/write.mts";
import { guid, list, page, PAGE, quoted } from "../integrations/_lib/odata.mts";
import { cookieSession } from "../integrations/_lib/session.mts";
import { oauthToken, tokenFlags, type Post } from "../src/token.ts";
import { CLI } from "./cli-repo.ts";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });

test("the shared client sends GET with the connector's headers, stays on its one origin, and names the system's error", async () => {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const answers = [json({ value: [1] }), json({ error: { message: "Company not found" } }, 404), json({ errorMessages: ["JQL is wrong"] }, 400)];
  const fetcher: Fetch = async (url, init) => (calls.push({ url, headers: init.headers }), answers.shift()!);
  const get = makeGet("https://api.example.com/v2.0/sandbox", () => ({ authorization: "Bearer t" }), fetcher);
  assert.deepEqual(await get("companies?$top=5"), { value: [1] });
  assert.equal(calls[0]?.url, "https://api.example.com/v2.0/sandbox/companies?$top=5");
  assert.equal(calls[0]?.headers.authorization, "Bearer t");
  await assert.rejects(get("companies(1)"), /GET \/v2\.0\/sandbox\/companies\(1\): 404 Company not found/);
  await assert.rejects(get("search"), /400 JQL is wrong/);
  await assert.rejects(get("https://evil.example.com/x"), /refusing to call https:\/\/evil\.example\.com/);
  await assert.rejects(get("//evil.example.com/x"), /refusing to call/);
  assert.equal(calls.length, 3);
  assert.equal(origin("dev1.service-now.com"), "https://dev1.service-now.com");
  assert.throws(() => origin("http://plain.example.com"), /only https/);
  assert.equal(query("/search", { q: "a b", top: 5, skip: undefined }), "/search?q=a+b&top=5");
  assert.throws(() => need({ A: "1" }, ["A", "B", "C"]), /set B, C in the connector's Connect form/);
});

test("a tool table becomes read-only MCP tools that check their inputs before any call", async () => {
  const paths: string[] = [];
  const tools: ReadTool[] = [
    {
      name: "x_list",
      description: "List things.",
      inputs: { top: { type: "integer", description: "How many.", max: 100 } },
      path: (a) => query("/things", { top: a.top as number }),
    },
    {
      name: "x_get",
      description: "Get one.",
      inputs: { id: { type: "string", description: "Its id.", required: true } },
      path: (a) => `/things/${encodeURIComponent(a.id as string)}`,
      shape: (b) => (b as { value: unknown }).value,
    },
  ];
  const server = readServer("x", tools, async (p) => (paths.push(p), { value: { id: 1 } }));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const listed = (await client.listTools()).tools;
  assert.deepEqual(
    listed.map((t) => [t.name, t.annotations?.readOnlyHint, t.inputSchema.required]),
    [
      ["x_list", true, []],
      ["x_get", true, ["id"]],
    ],
  );
  const call = async (name: string, args: object) => (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  assert.equal((await call("x_get", { id: "a/b" })).content[0]?.text, '{"id":1}');
  assert.match((await call("x_get", {})).content[0]?.text ?? "", /x_get needs "id"/);
  assert.match((await call("x_list", { top: 500 })).content[0]?.text ?? "", /at most 100/);
  assert.match((await call("x_list", { top: "5" })).content[0]?.text ?? "", /whole number/);
  assert.equal((await call("x_delete", {})).isError, true);
  assert.deepEqual(paths, ["/things/a%2Fb"]);
  await client.close();
});

const WRITES: WriteTool[] = [
  {
    name: "x_create",
    description: "Create a thing.",
    inputs: {
      title: { type: "string", description: "Title.", required: true },
      lines: { type: "list", description: "Lines.", required: true, max: 2, items: { qty: { type: "number", description: "How many.", required: true } } },
    },
    method: "POST",
    path: () => "things",
    body: (a) => ({ title: a.title, lines: a.lines }),
    shape: (b) => ({ id: (b as { id: string }).id }),
  },
  {
    name: "x_update",
    description: "Rename one.",
    inputs: { id: { type: "string", description: "Id.", required: true } },
    method: "PATCH",
    path: (a) => `things/${a.id as string}`,
    body: () => ({ name: "b" }),
    updates: true,
  },
];

test("write tools are off until their setting is on, check inputs and lists before any call, and send JSON to the one origin", async () => {
  const sent: { url: string; method?: string; body?: string; headers: Record<string, string> }[] = [];
  const fetcher: Fetch = async (url, init) => (sent.push({ url, ...init }), sent.length === 2 ? new Response(null, { status: 204 }) : json({ id: "7" }, 201));
  const send = makeSend("https://api.example.com/v1", () => ({ authorization: "Bearer t" }), fetcher);
  const open = async (on: boolean) => {
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "t", version: "1" });
    await Promise.all([readServer("x", [], async () => ({}), { tools: WRITES, send, setting: "X_WRITES", on }).connect(a), client.connect(b)]);
    const call = async (name: string, args: object) => (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
    return { client, call };
  };
  const off = await open(false);
  const listed = (await off.client.listTools()).tools;
  assert.deepEqual(
    listed.map((t) => [t.name, t.annotations?.readOnlyHint, t.annotations?.destructiveHint, t.inputSchema.required]),
    [
      ["x_create", false, false, ["title", "lines"]],
      ["x_update", false, true, ["id"]],
    ],
  );
  assert.match(listed[0]?.description ?? "", /Changes data: use a test or sandbox account/);
  assert.match((await off.call("x_create", { title: "a", lines: [{ qty: 1 }] })).content[0]?.text ?? "", /writes are off: set X_WRITES to on/);
  await off.client.close();
  const on = await open(true);
  assert.equal((await on.call("x_create", { title: "a", lines: [{ qty: 2 }] })).content[0]?.text, '{"id":"7"}');
  assert.equal((await on.call("x_update", { id: "7" })).content[0]?.text, "{}");
  assert.match((await on.call("x_create", { title: "a" })).content[0]?.text ?? "", /x_create needs "lines"/);
  assert.match((await on.call("x_create", { title: "a", lines: [] })).content[0]?.text ?? "", /at least one item/);
  assert.match((await on.call("x_create", { title: "a", lines: [{ qty: 1 }, { qty: 1 }, { qty: 1 }] })).content[0]?.text ?? "", /at most 2 items/);
  assert.match((await on.call("x_create", { title: "a", lines: [{ qty: "1" }] })).content[0]?.text ?? "", /"qty" must be a number/);
  assert.deepEqual(
    sent.map((s) => [s.method, s.url, s.body, s.headers["content-type"], s.headers.authorization]),
    [
      ["POST", "https://api.example.com/v1/things", '{"title":"a","lines":[{"qty":2}]}', "application/json", "Bearer t"],
      ["PATCH", "https://api.example.com/v1/things/7", '{"name":"b"}', "application/json", "Bearer t"],
    ],
  );
  await assert.rejects(send("POST", "https://evil.example.com/x", {}), /refusing to call/);
  await on.client.close();
});

test("only the word on turns writes on", () => {
  assert.deepEqual([writesOn({ X: " On " }, "X"), writesOn({ X: "yes" }, "X"), writesOn({}, "X")], [true, false, false]);
});

test("OData paging keeps $ in the query, ids are checked or quoted, and pages read v4 and v2 answers", () => {
  assert.deepEqual(Object.keys(PAGE), ["top", "skip", "filter"]);
  assert.equal(list("Items", {}), "Items?$top=20");
  assert.equal(
    list("A_Product", { top: 5, skip: 10, filter: "Name eq 'A B'" }, { $format: "json" }),
    "A_Product?$top=5&$skip=10&$filter=Name%20eq%20'A%20B'&$format=json",
  );
  assert.equal(guid("0A1B2C3D-4E5F-4A6B-8C7D-9E0F1A2B3C4D"), "0A1B2C3D-4E5F-4A6B-8C7D-9E0F1A2B3C4D");
  assert.throws(() => guid("1)/../x"), /must be an id/);
  assert.equal(quoted("O'Brien/1"), "'O''Brien%2F1'");
  assert.throws(() => quoted(""), /must be a text/);
  assert.deepEqual(page({ value: [1], "@odata.nextLink": "x" }), { items: [1], more: true });
  assert.deepEqual(page({ d: { results: [2] } }), { items: [2] });
  assert.deepEqual(page({ d: { SalesOrder: "1" } }), { SalesOrder: "1" });
});

test("a cookie session logs in once, sends the cookie, and logs in again after a 401", async () => {
  let logins = 0;
  const seen: string[] = [];
  const fetcher: Fetch = async (url, init) => {
    if (url.endsWith("/Login")) return (logins++, json({ SessionId: "s" }, 200, { "set-cookie": `B1SESSION=s${logins}; path=/b1s; HttpOnly` }));
    seen.push(init.headers.cookie ?? "");
    return seen.length === 2 ? json({}, 401) : json({ value: [] });
  };
  const session = cookieSession("https://b1.example.com:50000/b1s/v2/Login", { CompanyDB: "TEST", UserName: "u", Password: "p" }, fetcher);
  const get = makeGet("https://b1.example.com:50000/b1s/v2", session.headers, fetcher, session.renew);
  await get("Items");
  await get("Items");
  assert.deepEqual(seen, ["B1SESSION=s1", "B1SESSION=s1", "B1SESSION=s2"]);
  const refused = cookieSession("https://b1.example.com/Login", {}, async () => json({}, 401));
  await assert.rejects(refused.headers(), /login failed: 401/);
});

test("factory token oauth swaps keys named by flags for a token that lives at most 60 minutes", async () => {
  const now = new Date("2026-12-15T10:00:00Z");
  const sent: { url: string; headers: Record<string, string>; body: string }[] = [];
  const post =
    (answer: Response): Post =>
    async (url, init) => (sent.push({ url, ...init }), answer);
  const env = { BC_CLIENT_ID: "id", BC_CLIENT_SECRET: "s3cret", DINERO_API_KEY: "key" };
  const entra = [
    "--url",
    "https://login.example.com/t/oauth2/v2.0/token",
    "--client-id",
    "BC_CLIENT_ID",
    "--client-secret",
    "BC_CLIENT_SECRET",
    "--scope",
    "https://api.example.com/.default",
  ];
  assert.deepEqual(await oauthToken(entra, env, post(json({ access_token: "tok", expires_in: 3599 })), now), {
    value: "tok",
    expires_at: "2026-12-15T10:59:29.000Z",
  });
  assert.equal(sent[0]?.body, "grant_type=client_credentials&scope=https%3A%2F%2Fapi.example.com%2F.default&client_id=id&client_secret=s3cret");
  const long = await oauthToken(entra, env, post(json({ access_token: "tok", expires_in: 86400 })), now);
  assert.equal(long.expires_at, "2026-12-15T10:59:30.000Z");
  const dinero = [
    "--url",
    "https://authz.example.com/token",
    "--client-id",
    "BC_CLIENT_ID",
    "--client-secret",
    "BC_CLIENT_SECRET",
    "--auth",
    "basic",
    "--grant",
    "password",
    "--username",
    "DINERO_API_KEY",
    "--password",
    "DINERO_API_KEY",
  ];
  await oauthToken(dinero, env, post(json({ access_token: "d", expires_in: 3600 })), now);
  assert.equal(sent[2]?.headers.authorization, `Basic ${Buffer.from("id:s3cret").toString("base64")}`);
  assert.equal(sent[2]?.body, "grant_type=password&username=key&password=key");
  await assert.rejects(oauthToken(entra, env, post(json({ error: "invalid_client", error_description: "Bad secret" }, 401)), now), /401 Bad secret/);
  await assert.rejects(oauthToken(entra, {}, post(json({})), now), /BC_CLIENT_ID, which is not set/);
  assert.throws(() => tokenFlags(["--url", "http://x", "--client-id", "A", "--client-secret", "B"]), /must start with https/);
  assert.throws(() => tokenFlags(["--secret", "s3cret"]), /unknown or empty flag/);
  assert.throws(() => execFileSync(process.execPath, [CLI, "token", "oauth", "--url", "https://x.example.com"], { stdio: "pipe" }), /--client-id is required/);
});
