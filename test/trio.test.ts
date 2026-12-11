// Tests for the lethal trio in src/trio.ts: connectors that together read private data, read untrusted content and write outward form
// the trio; a project with them needs allow_trio naming a decision record. Tags must name listed tools, and this repo passes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkConnector, loadConnector, readConnectors, type Connector } from "../src/checks/connectors.ts";
import { readProjectChecks } from "../src/checks/projects.ts";
import { checkTrio, lethalTrio, trioText } from "../src/trio.ts";

const make = (name: string, tools: Partial<Connector["tools"]>, tags?: Connector["tags"]): Connector => ({
  ...loadConnector("economic"),
  name,
  tools: { read: [], write: [], irreversible: [], deny: [], ...tools },
  tags,
});
const crm = make("crm", { read: ["crm_get_customer"] }, { private_data: ["crm_get_customer"] });
const mail = make("mail", { read: ["mail_read"], write: ["mail_send"] }, { untrusted_input: ["mail_read"] });
const tickets = make("tickets", { read: ["ticket_get"] }, { untrusted_input: ["ticket_get"] });

test("the trio needs private data, untrusted content and an outward tool together", () => {
  assert.equal(lethalTrio([crm, tickets]), undefined);
  assert.equal(lethalTrio([mail, tickets]), undefined);
  const trio = lethalTrio([crm, mail]);
  assert.deepEqual(trio, { private: ["crm"], untrusted: ["mail"], outward: ["mail"] });
  assert.equal(trioText(trio!), "reads private data (crm), reads untrusted content (mail) and writes outward (mail)");
  assert.deepEqual(lethalTrio([loadConnector("economic"), loadConnector("signals")]), undefined);
});

test("a project with the trio needs allow_trio naming a decision record", () => {
  const rules = (allow?: string) => checkTrio({ name: "p", allow_trio: allow }, [crm, mail], ["ADR-0001"], "p.yaml").map((v) => v.detail);
  assert.match(rules()[0], /reads private data \(crm\).*add allow_trio with a decision record/);
  assert.match(rules("ADR-0099")[0], /ADR-0099, which is not in factory\/decisions/);
  assert.deepEqual(rules("ADR-0001"), []);
  assert.deepEqual(checkTrio({ name: "p" }, [crm, tickets], [], "p.yaml"), []);
});

test("tags must name listed tools, and this repo's connectors and projects pass", () => {
  const schema = JSON.parse(readFileSync("integrations/connector.schema.json", "utf8"));
  assert.deepEqual(checkConnector(make("x", { read: ["a"] }, { private_data: ["b"] }), schema, "x").map((v) => v.rule), ["connector-tag"]);
  assert.deepEqual(checkConnector(make("x", { read: ["a"] }, { private_data: ["a"] }), schema, "x"), []);
  assert.deepEqual(readConnectors(), []);
  assert.deepEqual(readProjectChecks(), []);
});
