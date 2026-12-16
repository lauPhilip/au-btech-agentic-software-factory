// Feature test for tool jobs: the real Wizard opens a repo with a script connector and two tool jobs. On its first look the read job calls
// the script with no agent, logs job.ran and saves the result in .factory/jobs/. The write job is refused, because the connector's zone is
// manual, and its script never runs. The Triggers page lists both jobs, and Run now runs the read job again as a person.
// A third job fails and has `issue: failed`: on Linux and macOS a fake `gh` sees it open one GitHub issue, and a second fail opens none.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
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
const unix = process.platform !== "win32";
let wizard: Wizard;
let bin: string;
let path: string | undefined;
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
  if (unix) {
    bin = mkdtempSync(join(tmpdir(), "fake-gh-"));
    mkdirSync(join(bin, "bin"));
    const gh = `#!/bin/sh\necho "$*" >> "${join(bin, "gh.log")}"\ncase "$*" in\n  *"POST repos/{owner}/{repo}/issues "*) echo 41 ;;\n  "auth status"*) echo "Logged in to github.com account tester" ;;\n  *) echo "[]" ;;\nesac\n`;
    writeFileSync(join(bin, "bin/gh"), gh);
    chmodSync(join(bin, "bin/gh"), 0o755);
    path = process.env.PATH;
    process.env.PATH = `${join(bin, "bin")}${delimiter}${path}`;
  }
  wizard = await openWizard({
    copy: ["integrations/scripts.schema.json"],
    files: { "factory/wizard.yaml": wizardYaml() + jobs, "integrations/erp/connector.yaml": connector, "integrations/erp/tools.yaml": tools },
  });
});

after(async () => {
  await wizard?.close();
  if (path !== undefined) process.env.PATH = path;
  if (bin) rmSync(bin, { recursive: true, force: true });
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

test("a failing job with issue: failed opens one GitHub issue, and a second fail opens none", { skip: !unix && "fake gh is a shell script" }, async () => {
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
  const log = readFileSync(join(bin, "gh.log"), "utf8");
  assert.equal(log.split("POST repos/{owner}/{repo}/issues ").length, 2);
  assert.match(log, /title=Job "Down check" failed -f body=<!-- factory-job: down-check -->/);
  assert.match(log, /db down[\s\S]*labels\[\]=factory-job --jq \.number/);
  const state = JSON.parse(readFileSync(join(wizard.repo, ".factory/jobs/issues.json"), "utf8")) as { open: Record<string, { number: number }> };
  assert.equal(state.open["Down check"].number, 41);
});
