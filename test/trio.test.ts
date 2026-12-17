// Tests for the lethal trio in src/trio.ts: connectors that together read private data, read untrusted content and write outward form
// the trio; a project with them needs allow_trio naming a decision record. Tags must name listed tools, and this repo passes.
// The Wizard refuses a thread in such a project until allow_trio names a record in factory/decisions/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stringify } from "yaml";
import { checkConnector, loadConnector, readConnectors, type Connector } from "../src/checks/connectors.ts";
import { readProjectChecks } from "../src/checks/projects.ts";
import { checkTrio, lethalTrio, trioText } from "../src/trio.ts";
import { trioBlock } from "../wizard/server/connectors.ts";
import { Hub } from "../wizard/server/hub.ts";
import { DEFAULT_CONFIG, Sessions } from "../wizard/server/sessions.ts";
import { ThreadTools } from "../wizard/server/tools.ts";
import type { Project } from "../wizard/server/projects.ts";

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
  assert.deepEqual(lethalTrio([loadConnector("economic"), loadConnector("signals")]), { private: ["economic"], untrusted: ["signals"], outward: ["economic"] });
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
  assert.deepEqual(
    checkConnector(make("x", { read: ["a"] }, { private_data: ["b"] }), schema, "x").map((v) => v.rule),
    ["connector-tag"],
  );
  assert.deepEqual(checkConnector(make("x", { read: ["a"] }, { private_data: ["a"] }), schema, "x"), []);
  assert.deepEqual(readConnectors(), []);
  assert.deepEqual(readProjectChecks(), []);
});

test("the Wizard blocks threads in a trio project until a decision record allows it", async () => {
  const repo = mkdtempSync(join(tmpdir(), "trio-"));
  try {
    for (const c of [crm, mail]) {
      mkdirSync(join(repo, "integrations", c.name), { recursive: true });
      writeFileSync(join(repo, "integrations", c.name, "connector.yaml"), stringify(c));
    }
    mkdirSync(join(repo, "factory/decisions"), { recursive: true });
    writeFileSync(join(repo, "factory/decisions/0001-trio.md"), "---\nid: ADR-0001\ntitle: Accept the trio\nstatus: accepted\n---\n");
    assert.match(trioBlock(repo, { name: "p", connectors: ["crm", "mail"] }) ?? "", /^lethal trio: the connectors together reads private data \(crm\)/);
    assert.match(trioBlock(repo, { name: "p", connectors: ["crm", "mail"], allow_trio: "ADR-0002" }) ?? "", /ADR-0002, which is not in/);
    assert.equal(trioBlock(repo, { name: "p", connectors: ["crm", "mail"], allow_trio: "ADR-0001" }), undefined);
    assert.equal(trioBlock(repo, { name: "p", connectors: ["crm", "gone"] }), undefined);
    const sessions = new Sessions(repo, new Hub(() => ({ type: "hello" })), { ...DEFAULT_CONFIG, eventLog: "off" });
    const project = {
      name: "p",
      description: "",
      repos: [],
      connectors: ["crm", "mail"],
      threads: { approval: "auto", workspace: "local" },
      context: "",
      notes: [],
    } as Project;
    const tools = new ThreadTools(
      sessions,
      project,
      async () => true,
      () => [],
      () => false,
    );
    assert.match(await tools.call("start_thread", { title: "Answer mail", task: "Reply to customers." }), /^not started: lethal trio: /);
    assert.deepEqual(sessions.list(), []);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
