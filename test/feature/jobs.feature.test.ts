// Feature test for tool jobs: the real Wizard opens a repo with a script connector and two tool jobs. On its first look the read job calls
// the script with no agent, logs job.ran and saves the result in .factory/jobs/. The write job is refused, because the connector's zone is
// manual, and its script never runs.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { openWizard, until, wizardYaml, type Wizard } from "./wizard.ts";

const connector = `name: erp
description: ERP reports from our own scripts
owner: "@ada"
environment: sandbox
status: draft
run: { command: factory, args: [integrations, serve, erp] }
hosts: []
secrets: []
tools: { read: [erp_stock], write: [erp_note], irreversible: [], deny: [] }
`;
const script = (code: string) => `[${JSON.stringify(process.execPath)}, -e, ${JSON.stringify(code)}, "--", "{item}"]`;
const input = `inputs: { item: { type: string, description: Item, pattern: "[A-Z0-9-]+" } }`;
const tools = `tools:
  - { name: erp_stock, description: Stock, run: ${script("console.log(JSON.stringify({ item: process.argv[1], on_hand: 42 }))")}, ${input} }
  - { name: erp_note, description: Note, run: ${script("require('fs').writeFileSync('noted', '1')")}, ${input} }
`;
const jobs = `triggers:
  - { name: Stock check, on: every, then: tool, minutes: 5, tool: erp/erp_stock, args: { item: A-100 } }
  - { name: Add note, on: every, then: tool, minutes: 5, tool: erp/erp_note, args: { item: A-100 } }
`;
let wizard: Wizard;

before(async () => {
  wizard = await openWizard({
    copy: ["integrations/scripts.schema.json"],
    files: { "factory/wizard.yaml": wizardYaml() + jobs, "integrations/erp/connector.yaml": connector, "integrations/erp/tools.yaml": tools },
  });
});

after(async () => {
  await wizard?.close();
});

test("a read job runs without an agent and a write job in a manual zone is refused", async () => {
  const log = join(wizard.repo, ".factory/wizard/jobs.jsonl");
  const read = () =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .trim()
          .split("\n")
          .map((l) => JSON.parse(l) as { type: string; data: Record<string, unknown> })
      : [];
  const events = await until(
    async () => read(),
    (e) => e.length >= 2,
    60_000,
  );
  const by = Object.fromEntries(events.map((e) => [e.data.job, e]));
  assert.equal(by["Stock check"].type, "job.ran");
  assert.equal(by["Add note"].type, "job.refused");
  assert.equal(by["Add note"].data.reason, "write tool, zone default is manual");
  const saved = JSON.parse(readFileSync(join(wizard.repo, ".factory/jobs/stock-check.json"), "utf8")) as { ok: boolean; text: string };
  assert.deepEqual([saved.ok, JSON.parse(saved.text)], [true, { item: "A-100", on_hand: 42 }]);
  assert.equal(existsSync(join(wizard.repo, "integrations/erp/noted")), false);
});
