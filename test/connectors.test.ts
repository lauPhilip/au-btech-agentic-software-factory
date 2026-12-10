// Tests for connector modules in integrations/: the schema check, tool classes, and how a connector becomes an MCP server and a tool policy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkConnector, loadConnector } from "../src/checks/connectors.ts";
import { serverEntry, toolPolicy } from "../src/integrations.ts";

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
