// Tests for the e-conomic connector against recorded answers: the client builds paths, sends the tokens and calls only its own host,
// and the MCP server offers read tools, plus write tools from integrations/_lib/write.mts when it is given them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BASE, itemPath, listPath, makeClient, slim, tokensFrom, type Fetch } from "../integrations/economic/src/api.mts";
import { READ_TOOLS, createServer as createEconomic } from "../integrations/economic/src/tools.mts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

const answers = JSON.parse(readFileSync("integrations/economic/test/answers.json", "utf8")) as Record<string, unknown>;
const recorded =
  (seen: { url: string; headers: Record<string, string> }[]): Fetch =>
  async (url, init) => {
    seen.push({ url, headers: init.headers });
    const answer = answers[url.replace(BASE, "")] as { status?: number; body?: unknown } | undefined;
    if (!answer) return new Response("{}", { status: 404, statusText: "Not Found" });
    return answer.status ? new Response(JSON.stringify(answer.body), { status: answer.status }) : new Response(JSON.stringify(answer));
  };

test("e-conomic client builds paths, sends the tokens and calls only its own host", async () => {
  assert.equal(listPath("/customers"), "/customers?skippages=0&pagesize=20");
  assert.equal(listPath("/customers", { page: 2, pageSize: 5000, filter: "name$like:a b" }), "/customers?skippages=2&pagesize=1000&filter=name%24like%3Aa+b");
  assert.equal(itemPath("/products", "A/1 b_c"), "/products/A_6_1_9_b_8_c");
  assert.deepEqual(tokensFrom({ ECONOMIC_APP_SECRET_TOKEN: "a" }), { app: "a", grant: "" });
  const seen: { url: string; headers: Record<string, string> }[] = [];
  const get = makeClient({ app: "demo", grant: "demo" }, recorded(seen));
  assert.deepEqual(await get("/customers/101"), answers["/customers/101"]);
  assert.deepEqual([seen[0].headers["X-AppSecretToken"], seen[0].headers["X-AgreementGrantToken"]], ["demo", "demo"]);
  await assert.rejects(get("/customers/999"), /GET \/customers\/999: 404 E04000: Customer not found/);
  await assert.rejects(get("//evil.example.com/x"), /refusing to call https:\/\/evil.example.com/);
  await assert.rejects(makeClient({ app: "", grant: "" }, recorded(seen))("/self"), /set ECONOMIC_APP_SECRET_TOKEN/);
  assert.equal(seen.length, 2);
  assert.deepEqual(slim({ collection: [1], pagination: { skipPages: 0, pageSize: 20, results: 1 }, metaData: {} }), {
    items: [1],
    pagination: { page: 0, pageSize: 20, total: 1 },
  });
});

test("feature: the e-conomic connector answers over MCP with read tools only", async () => {
  const seen: { url: string; headers: Record<string, string> }[] = [];
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createEconomic(makeClient({ app: "demo", grant: "demo" }, recorded(seen))).connect(serverSide);
  const client = new Client({ name: "test", version: "0.1.0" });
  await client.connect(clientSide);
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((t) => t.name),
    READ_TOOLS.map((t) => t.name),
  );
  assert.ok(tools.every((t) => t.annotations?.readOnlyHint === true));
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
    return { text: result.content[0].text, isError: result.isError === true };
  };
  const customers = JSON.parse((await call("economic_list_customers", { filter: "name$like:acme" })).text);
  assert.deepEqual([customers.items[0].name, customers.pagination.total, "metaData" in customers], ["Acme ApS", 1, false]);
  assert.match((await call("economic_get_product", { number: "A/1" })).text, /Consulting hour/);
  assert.match((await call("economic_get_agreement")).text, /Demo Company/);
  assert.deepEqual(await call("economic_get_customer", { number: 999 }), { text: "GET /customers/999: 404 E04000: Customer not found.", isError: true });
  assert.deepEqual(await call("economic_get_customer", { number: "101" }), { text: 'economic_get_customer needs "number" as a whole number', isError: true });
  assert.equal((await call("economic_book_draft_invoice", { number: 1 })).isError, true);
  assert.equal(seen.length, 4);
  await client.close();
});

test("the e-conomic server serves write tools next to its read tools, and they stay off until the writes setting is on", async () => {
  const sent: unknown[] = [];
  const tools = [{ name: "economic_x", description: "X.", inputs: {}, method: "POST" as const, path: () => "/x", body: () => ({ a: 1 }) }];
  const open = async (on: boolean) => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const send = async (...args: unknown[]) => (sent.push(args), { ok: true });
    await createEconomic(async () => ({}), { tools, send, setting: "ECONOMIC_WRITES", on }).connect(serverSide);
    const client = new Client({ name: "test", version: "0.1.0" });
    await client.connect(clientSide);
    return client;
  };
  const off = await open(false);
  const listed = (await off.listTools()).tools;
  assert.deepEqual([listed.length, listed.at(-1)?.name, listed.at(-1)?.annotations?.readOnlyHint], [READ_TOOLS.length + 1, "economic_x", false]);
  const text = async (client: Client) => ((await client.callTool({ name: "economic_x", arguments: {} })) as { content: { text: string }[] }).content[0].text;
  assert.match(await text(off), /writes are off: set ECONOMIC_WRITES to on/);
  await off.close();
  const on = await open(true);
  assert.equal(await text(on), '{"ok":true}');
  assert.deepEqual(sent, [["POST", "/x", { a: 1 }]]);
  await on.close();
});
