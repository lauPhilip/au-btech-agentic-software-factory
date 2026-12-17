// Tests for the write tools of our business connectors (specs/connector-writes). Each connector with writes has a `writes` block in
// test/answers.json: the exact method, URL and JSON body a write must send, the system's answer and what the tool returns. The tests
// check that writes are off until the connector's <NAME>_WRITES setting is on, that connector.yaml defaults it to off, that bad inputs
// never reach the network, and that a write sends the recorded request. No test calls a real system.
// New file so the read tests in business-connectors.test.ts stay as they are.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { loadConnector } from "../src/checks/connectors.ts";
import { readServer } from "../integrations/_lib/server.mts";
import { writesOn, type WriteTool } from "../integrations/_lib/write.mts";
import type { Fetch, Send } from "../integrations/_lib/http.mts";

type Write = { tool: string; args: object; method: string; url: string; body: unknown; answer: unknown; result: unknown };
type Answers = {
  env: Record<string, string>;
  headers: Record<string, string>;
  writes: Write[];
  refusedWrites: { tool: string; args: object; match: string }[];
};
type Module = { WRITES: WriteTool[]; connectSend: (env: Record<string, string | undefined>, fetcher?: Fetch) => Send };
type Sent = { url: string; method?: string; body?: string; headers: Record<string, string> };

const WRITERS = [
  "jira",
  "servicenow",
  "hubspot",
  "salesforce",
  "business-central",
  "dinero",
  "economic",
  "netsuite",
  "shopify",
  "xero",
  "quickbooks",
  "odoo",
  "zendesk",
  "billy",
];

async function open(m: Module, env: Record<string, string>, setting: string, fetcher: Fetch) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  const writes = { tools: m.WRITES, send: m.connectSend(env, fetcher), setting, on: writesOn(env, setting) };
  await Promise.all([readServer("x", [], async () => ({}), writes).connect(a), client.connect(b)]);
  const call = async (name: string, args: object) =>
    (await client.callTool({ name, arguments: args as Record<string, unknown> })) as { content: { text: string }[]; isError?: boolean };
  return { client, call };
}

for (const name of WRITERS) {
  test(`${name}: writes are off by default, bad inputs stop before the network, and each write sends the recorded request`, async () => {
    const m = (await import(`../integrations/${name}/src/tools.mts`)) as Module;
    const answers = JSON.parse(readFileSync(`integrations/${name}/test/answers.json`, "utf8")) as Answers;
    const settings = loadConnector(name).settings ?? {};
    const setting = Object.keys(settings).find((k) => k.endsWith("_WRITES"));
    assert.ok(setting, "connector.yaml has a <NAME>_WRITES setting");
    assert.equal(settings[setting].default, "off");
    const sent: Sent[] = [];
    const fetcher: Fetch = async (url, init) => {
      sent.push({ url, ...init });
      const sameBody = (w: Write) => isDeepStrictEqual(JSON.parse(init.body ?? "null"), w.body);
      const hit = answers.writes.find((w) => w.url === url && w.method === init.method && sameBody(w));
      return new Response(JSON.stringify(hit?.answer ?? { message: `no recorded answer for ${url}` }), { status: hit ? 201 : 404 });
    };
    const off = await open(m, answers.env, setting, fetcher);
    const first = answers.writes[0]!;
    assert.match((await off.call(first.tool, first.args)).content[0]?.text ?? "", new RegExp(`writes are off: set ${setting} to on`));
    await off.client.close();
    const on = await open(m, { ...answers.env, [setting]: "on" }, setting, fetcher);
    for (const w of answers.writes) {
      const out = await on.call(w.tool, w.args);
      assert.equal(out.isError, false, `${w.tool}: ${out.content[0]?.text}`);
      assert.deepEqual(JSON.parse(out.content[0]?.text ?? ""), w.result, w.tool);
    }
    for (const r of answers.refusedWrites) assert.match((await on.call(r.tool, r.args)).content[0]?.text ?? "", new RegExp(r.match), r.tool);
    assert.deepEqual(
      sent.map((s) => [s.method, s.url, JSON.parse(s.body ?? "null")]),
      answers.writes.map((w) => [w.method, w.url, w.body]),
    );
    for (const s of sent) for (const [k, v] of Object.entries(answers.headers)) assert.equal(s.headers[k], v);
    await on.client.close();
  });
}
