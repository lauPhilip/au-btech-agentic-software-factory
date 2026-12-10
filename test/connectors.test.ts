// Tests for connector modules in integrations/: the schema check, tool classes, the contract check against a fake connector,
// and how a connector becomes an MCP server and a tool policy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkConnector, loadConnector } from "../src/checks/connectors.ts";
import { serverEntry, toolPolicy } from "../src/integrations.ts";
import { checkContract, compareTools } from "../src/checks/contract.ts";
import { fileURLToPath } from "node:url";

const schema = JSON.parse(readFileSync(new URL("../integrations/connector.schema.json", import.meta.url), "utf8"));

test("connector modules are validated and each tool sits in one class", () => {
  const economic = loadConnector("economic");
  assert.deepEqual(checkConnector(economic, schema, "economic"), []);
  const twice = { ...economic, tools: { ...economic.tools, deny: [...economic.tools.deny, "economic_book_draft_invoice"] } };
  assert.deepEqual(checkConnector(twice, schema, "economic").map((v) => v.rule), ["connector-tool-class"]);
  assert.deepEqual(checkConnector({ ...economic, environment: "production" }, schema, "economic").map((v) => v.rule), ["connector-schema"]);
  assert.equal(economic.status, "draft");
  assert.deepEqual(checkConnector({ ...economic, hosts: ["https://example.com"] }, schema, "economic").map((v) => v.rule), ["connector-schema"]);
  assert.deepEqual(checkConnector({ ...economic, hosts: ["*.example.com"] }, schema, "economic"), []);
});

test("a connector becomes a pinned MCP server and a tool policy", () => {
  const economic = loadConnector("economic");
  assert.deepEqual(serverEntry(economic).args, ["-y", "@available-dev/e-conomic-mcp@0.3.0"]);
  assert.equal(serverEntry(economic).env.ECONOMIC_APP_SECRET_TOKEN, "${ECONOMIC_APP_SECRET_TOKEN}");
  const policy = toolPolicy(economic);
  assert.ok(policy.approval.includes("mcp__economic__economic_book_draft_invoice"));
  assert.deepEqual(policy.deny, ["mcp__economic__economic_request"]);
});

test("the contract check compares the tools a connector offers with connector.yaml", async () => {
  const fake = {
    ...loadConnector("economic"),
    name: "fake",
    run: { command: process.execPath, args: ["--import", "tsx", fileURLToPath(new URL("fixtures/fake-connector.ts", import.meta.url))] },
    tools: { read: ["fake_list"], write: ["fake_create"], irreversible: [], deny: [] },
  };
  assert.deepEqual(await checkContract(fake, "fake"), []);
  const drifted = { ...fake, tools: { ...fake.tools, write: ["fake_delete"] } };
  assert.deepEqual((await checkContract(drifted, "fake")).map((v) => v.detail), [
    'tool "fake_create" is offered but not in connector.yaml',
    'tool "fake_delete" is in connector.yaml but not offered',
  ]);
  assert.equal(compareTools(fake, [], "fake").length, 2);
  const broken = await checkContract({ ...fake, run: { command: "no-such-command-here", args: [] } }, "fake");
  assert.match(broken[0].detail, /could not start/);
});
