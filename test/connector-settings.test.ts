// Unit tests for what a user brings to a connector: settings filled into hosts and mint commands (src/connector-settings.ts), and the
// connector.yaml rules for settings, keys, check and rotate_by in src/checks/connectors.ts. New file because these are a new module.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkConnector, loadConnector } from "../src/checks/connectors.ts";
import { fill, fillHosts, placeholders, withDefaults } from "../src/connector-settings.ts";

const schema = JSON.parse(readFileSync(new URL("../integrations/connector.schema.json", import.meta.url), "utf8"));
const economic = loadConnector("economic");
const rules = (c: object, today = "2026-12-15") => checkConnector(c, schema, "x", today).map((v) => v.rule);

test("settings fill ${NAME} in hosts and texts, and a filled host must stay one plain host", () => {
  assert.deepEqual(placeholders("https://login.example.com/${TENANT}/token?x=${SCOPE}"), ["TENANT", "SCOPE"]);
  assert.equal(fill("a/${TENANT}/b", { TENANT: "t1" }), "a/t1/b");
  assert.throws(() => fill("${TENANT}", {}), /TENANT is not filled in/);
  assert.deepEqual(fillHosts(["${INSTANCE}.service-now.com", "${HOST}", "api.example.com"], { INSTANCE: "dev123", HOST: "SAP.Corp.example" }), [
    "dev123.service-now.com",
    "sap.corp.example",
    "api.example.com",
  ]);
  for (const bad of ["evil.com/x", "a.com,b.com", "*.corp.example", "localhost"]) {
    assert.throws(() => fillHosts(["${HOST}"], { HOST: bad }), /not a host name|wildcard/, bad);
  }
  assert.deepEqual(withDefaults({ ENV: { default: "sandbox" }, TENANT: {} }, { TENANT: "t" }), { ENV: "sandbox", TENANT: "t" });
});

test("connector.yaml: placeholders need a setting, check must be a read tool, and rotate_by lets a reviewed connector keep a static key", () => {
  const settings = { INSTANCE: { label: "Instance" } };
  assert.deepEqual(rules({ ...economic, hosts: ["${INSTANCE}.service-now.com"], settings }), []);
  assert.deepEqual(rules({ ...economic, hosts: ["${INSTANCE}.service-now.com"] }), ["connector-setting"]);
  assert.deepEqual(rules({ ...economic, hosts: ["${instance}.example.com"] }), ["connector-schema"]);
  assert.deepEqual(rules({ ...economic, mint: { ECONOMIC_APP_SECRET_TOKEN: "x ${TENANT}" } }), ["connector-setting"]);
  assert.deepEqual(rules({ ...economic, check: "economic_get_agreement" }), []);
  assert.deepEqual(rules({ ...economic, check: "economic_book_invoice" }), ["connector-check"]);
  assert.deepEqual(rules({ ...economic, keys: { ECONOMIC_APP_SECRET_TOKEN: { label: "App secret token", help: "https://example.com" } } }), []);
  assert.deepEqual(rules({ ...economic, keys: { ECONOMIC_APP_SECRET_TOKEN: {} } }), ["connector-schema"]);
  assert.deepEqual(rules({ ...economic, settings: { REGION: { label: "Region", default: "eu", colour: "red" } } }), ["connector-schema"]);
  const reviewed = { ...economic, status: "reviewed" };
  const dates = { ECONOMIC_APP_SECRET_TOKEN: "2027-06-01", ECONOMIC_AGREEMENT_GRANT_TOKEN: "2027-06-01" };
  assert.deepEqual(rules({ ...reviewed, rotate_by: dates }), []);
  assert.deepEqual(rules({ ...reviewed, rotate_by: dates }, "2027-06-02"), ["connector-long-lived-secret", "connector-long-lived-secret"]);
  assert.deepEqual(rules({ ...economic, rotate_by: { OTHER: "2027-06-01" } }), ["connector-rotate"]);
  assert.deepEqual(rules({ ...economic, rotate_by: { ECONOMIC_APP_SECRET_TOKEN: "June" } }), ["connector-schema"]);
});
