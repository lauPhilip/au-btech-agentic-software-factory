// Tests for the business connectors built on integrations/_lib (Business Central and the ones after it). Each connector has
// test/answers.json: the calls an agent makes, the exact URL and headers the connector must send, the system's answer and what the
// tool returns. The tests run each connector over MCP against those answers, check that refused inputs never reach the network, that a
// missing key is named, that variants (another host or sign-in) send the right request, and that connector.yaml lists exactly the tools
// the server offers. A tool that reads over POST records its body too. A session login (SAP Business One) gets a fake cookie. Xero finds its
// organisation after a browser sign-in. No test calls a real system.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { checkConnector, loadConnector } from "../src/checks/connectors.ts";
import { readServer, type ReadTool } from "../integrations/_lib/server.mts";
import type { Fetch, Get } from "../integrations/_lib/http.mts";

type Call = { tool: string; args: object; url: string; body?: unknown; answer: unknown; result: unknown };
type Answers = {
  env: Record<string, string>;
  headers: Record<string, string>;
  calls: Call[];
  refused: { tool: string; args: object; match: string }[];
  missing: string;
};
type Module = { TOOLS: ReadTool[]; WRITES?: { name: string }[]; connect: (env: Record<string, string | undefined>, fetcher?: Fetch) => Get };

const CONNECTORS = [
  "business-central",
  "salesforce",
  "hubspot",
  "servicenow",
  "jira",
  "sap-s4",
  "sharepoint",
  "dinero",
  "sap-b1",
  "uniconta",
  "xero",
  "odoo",
  "shopify",
  "netsuite",
  "billy",
  "zendesk",
  "quickbooks",
];
const schema = JSON.parse(readFileSync("integrations/connector.schema.json", "utf8"));

function login(): Response {
  const headers = new Headers();
  headers.append("set-cookie", "B1SESSION=test-session; path=/b1s; HttpOnly");
  headers.append("set-cookie", "ROUTEID=.node1; path=/b1s");
  return new Response("{}", { headers });
}

async function open(m: Module, env: Record<string, string>, fetcher: Fetch) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([readServer("x", m.TOOLS, m.connect(env, fetcher)).connect(a), client.connect(b)]);
  const call = async (name: string, args: object) =>
    (await client.callTool({ name, arguments: args as Record<string, unknown> })) as { content: { text: string }[]; isError?: boolean };
  return { client, call };
}

for (const name of CONNECTORS) {
  test(`${name}: connector.yaml is valid and lists exactly the read and write tools the server offers`, async () => {
    const yaml = loadConnector(name);
    assert.deepEqual(checkConnector(yaml, schema, name), []);
    const m = (await import(`../integrations/${name}/src/tools.mts`)) as Module;
    assert.deepEqual(m.TOOLS.map((t) => t.name).sort(), [...yaml.tools.read].sort());
    assert.deepEqual([[...yaml.tools.write].sort(), yaml.tools.irreversible], [(m.WRITES ?? []).map((t) => t.name).sort(), []]);
    assert.ok(yaml.check && yaml.tools.read.includes(yaml.check));
  });

  test(`${name}: tools send the recorded requests and return the recorded answers; bad inputs and missing keys stop before the network`, async () => {
    const m = (await import(`../integrations/${name}/src/tools.mts`)) as Module;
    const answers = JSON.parse(readFileSync(`integrations/${name}/test/answers.json`, "utf8")) as Answers;
    const sent: { url: string; headers: Record<string, string>; body?: unknown }[] = [];
    const fetcher: Fetch = async (url, init) => {
      if (init.method === "POST" && url.endsWith("/Login")) return login();
      const body = init.body === undefined ? undefined : JSON.parse(init.body);
      sent.push({ url, headers: init.headers, ...(body === undefined ? {} : { body }) });
      const hit = answers.calls.find((c) => c.url === url && JSON.stringify(c.body) === JSON.stringify(body));
      return new Response(JSON.stringify(hit?.answer ?? { error: { message: `no recorded answer for ${url}` } }), { status: hit ? 200 : 404 });
    };
    const { client, call } = await open(m, answers.env, fetcher);
    for (const c of answers.calls) {
      const out = await call(c.tool, c.args);
      assert.equal(out.isError, false, `${c.tool}: ${out.content[0]?.text}`);
      assert.deepEqual(JSON.parse(out.content[0]?.text ?? ""), c.result, c.tool);
    }
    assert.deepEqual(
      sent.map((s) => [s.url, s.body]),
      answers.calls.map((c) => [c.url, c.body]),
    );
    for (const s of sent) for (const [k, v] of Object.entries(answers.headers)) assert.equal(s.headers[k], v);
    for (const r of answers.refused) assert.match((await call(r.tool, r.args)).content[0]?.text ?? "", new RegExp(r.match), r.tool);
    assert.equal(sent.length, answers.calls.length, "refused calls never reach the network");
    await client.close();
    for (const v of answers.variants ?? []) {
      const other = await open(m, v.env, async (url, init) => (sent.push({ url, headers: init.headers }), new Response("{}")));
      await other.call(answers.calls[0]!.tool, answers.calls[0]!.args);
      assert.deepEqual(sent.at(-1), { url: v.url, headers: { accept: "application/json", ...v.headers } }, "a variant of the first call");
      await other.client.close();
    }
    const bare = await open(m, {}, fetcher);
    const first = answers.calls[0]!;
    assert.match((await bare.call(first.tool, first.args)).content[0]?.text ?? "", new RegExp(answers.missing));
    await bare.client.close();
  });
}

test("xero: after a browser sign-in with no XERO_TENANT_ID, the first organisation from /connections goes in the header, looked up once", async () => {
  const m = (await import("../integrations/xero/src/tools.mts")) as Module;
  const sent: { url: string; headers: Record<string, string> }[] = [];
  const fetcher: Fetch = async (url, init) => {
    sent.push({ url, headers: init.headers });
    return Response.json(url.endsWith("/connections") ? [{ tenantId: "t-1", tenantType: "ORGANISATION" }] : { Organisations: [] });
  };
  const get = m.connect({ XERO_TOKEN: "tok" }, fetcher);
  await get("Organisation");
  await get("Organisation");
  assert.deepEqual(
    sent.map((s) => [s.url, s.headers["xero-tenant-id"]]),
    [
      ["https://api.xero.com/connections", undefined],
      ["https://api.xero.com/api.xro/2.0/Organisation", "t-1"],
      ["https://api.xero.com/api.xro/2.0/Organisation", "t-1"],
    ],
  );
});
