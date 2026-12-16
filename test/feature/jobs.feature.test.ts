// Feature test for tool jobs: the real Wizard opens a repo with a script connector and two tool jobs. On its first look the read job calls
// the script with no agent, logs job.ran and saves the result in .factory/jobs/. The write job is refused, because the connector's zone is
// manual, and its script never runs. The Triggers page lists both jobs, and Run now runs the read job again as a person.
// A third job fails and has `issue: failed`: a fake `gh` (fake-gh.ts) sees it open one GitHub issue, and a second fail opens none.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fakeGh, type FakeGh } from "./fake-gh.ts";
import { openPage, openWizard, until, wizardYaml, type Wizard } from "./wizard.ts";

const connector = `name: erp
description: ERP reports from our own scripts
owner: "@ada"
environment: sandbox
status: draft
run: { command: factory, args: [integrations, serve, erp] }
hosts: []
secrets: []
tools: { read: [erp_stock, erp_down], write: [erp_note], irreversible: [], deny: [] }
`;
const script = (code: string) => `[${JSON.stringify(process.execPath)}, -e, ${JSON.stringify(code)}, "--", "{item}"]`;
const input = `inputs: { item: { type: string, description: Item, pattern: "[A-Z0-9-]+" } }`;
const tools = `tools:
  - { name: erp_stock, description: Stock, run: ${script("console.log(JSON.stringify({ item: process.argv[1], on_hand: 42 }))")}, ${input} }
  - { name: erp_note, description: Note, run: ${script("require('fs').writeFileSync('noted', '1')")}, ${input} }
  - { name: erp_down, description: Down, run: ${script("console.error('db down'); process.exit(1)")}, ${input} }
`;
const jobs = `triggers:
  - { name: Stock check, on: every, then: tool, minutes: 5, tool: erp/erp_stock, args: { item: A-100 } }
  - { name: Add note, on: every, then: tool, minutes: 5, tool: erp/erp_note, args: { item: A-100 } }
  - { name: Down check, on: every, then: tool, minutes: 5, tool: erp/erp_down, args: { item: A-100 }, issue: failed }
`;
let wizard: Wizard;
let gh: FakeGh | undefined;
type Event = { type: string; actor: string; data: Record<string, unknown> };
const events = (): Event[] => {
  const log = join(wizard.repo, ".factory/wizard/jobs.jsonl");
  return existsSync(log)
    ? readFileSync(log, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as Event)
    : [];
};

before(async () => {
  gh = fakeGh([
    ["POST repos/{owner}/{repo}/issues ", "41"],
    ["auth status", "Logged in to github.com account tester"],
  ]);
  wizard = await openWizard({
    copy: ["integrations/scripts.schema.json"],
    files: { "factory/wizard.yaml": wizardYaml() + jobs, "integrations/erp/connector.yaml": connector, "integrations/erp/tools.yaml": tools },
  });
});

after(async () => {
  await wizard?.close();
  gh?.restore();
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

test("the Triggers page lists tool jobs, and Run now runs one as a person", async () => {
  const { page } = wizard;
  await openPage(page, "Triggers");
  const table = page.getByRole("table", { name: "Triggers" });
  await table
    .getByRole("row", { name: /Stock check/ })
    .getByText(/every 5 min/)
    .waitFor();
  await table
    .getByRole("row", { name: /Add note/ })
    .getByText(/refused: write tool/)
    .waitFor();
  await table
    .getByRole("row", { name: /Stock check/ })
    .getByText(/^1 run$/)
    .waitFor();
  await table.getByRole("button", { name: "Run Stock check now" }).click();
  const after = await until(
    async () => events(),
    (e) => e.some((x) => x.actor === "human"),
    30_000,
  );
  assert.deepEqual(
    after.filter((e) => e.actor === "human").map((e) => [e.type, e.data.job, e.data.by]),
    [["job.ran", "Stock check", "person"]],
  );
  await table
    .getByRole("row", { name: /Stock check/ })
    .getByText(/^2 runs$/)
    .waitFor();
});

test("a failing job with issue: failed opens one GitHub issue, and a second fail opens none", async () => {
  const opened = await until(
    async () => events(),
    (e) => e.some((x) => x.type === "job.issue"),
    60_000,
  );
  assert.deepEqual(
    opened.filter((e) => e.type === "job.issue").map((e) => [e.data.job, e.data.issue, e.data.action]),
    [["Down check", 41, "opened"]],
  );
  const { page } = wizard;
  await openPage(page, "Triggers");
  await page.getByRole("table", { name: "Triggers" }).getByRole("button", { name: "Run Down check now" }).click();
  await until(
    async () => events(),
    (e) => e.filter((x) => x.type === "job.failed" && x.data.job === "Down check").length >= 2,
    30_000,
  );
  const log = gh?.log() ?? "";
  assert.equal(log.split("POST repos/{owner}/{repo}/issues ").length, 2);
  assert.match(log, /title=Job \\?"Down check\\?" failed"? -f "?body=<!-- factory-job: down-check -->/);
  assert.match(log, /db down[\s\S]*labels\[\]=factory-job --jq \.number/);
  const file = join(wizard.repo, ".factory/jobs/issues.json");
  const state = await until(
    async () => {
      try {
        return JSON.parse(readFileSync(file, "utf8")) as { open: Record<string, { number: number }> };
      } catch {
        return undefined;
      }
    },
    (s) => s?.open["Down check"]?.number === 41,
    10_000,
  );
  assert.equal(state?.open["Down check"].number, 41);
});
