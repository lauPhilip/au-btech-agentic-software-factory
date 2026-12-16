// Feature test for connector write tools: a project adds the real Jira connector, and the fake lead calls its write tool through the
// Wizard. Writes are off by default, so the call answers "writes are off" and nothing is sent. Jira now reads private data and outside
// text and can write, so the project forms the lethal trio and the lead may start no thread until allow_trio names a decision record.
// The connector runs from TypeScript through tsx, which can take a while to start on Windows CI, so each answer gets two minutes.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { openWizard, pickProject, tellLead, wizardYaml, type Wizard } from "./wizard.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const yaml = readFileSync(join(ROOT, "integrations/jira/connector.yaml"), "utf8");
const run = `run:\n  command: ${JSON.stringify(process.execPath)}\n  args: ${JSON.stringify([join(ROOT, "node_modules/tsx/dist/cli.mjs"), join(ROOT, "integrations/jira/src/server.mts")])}\n`;
const connector = yaml.replace(/run:\n(?: {2}.*\n)+/, run);
let wizard: Wizard;

before(async () => {
  const project =
    "version: 1\nname: demo\ndescription: A demo project.\nrepos: [{ github: example/demo, main: true }]\nconnectors: [jira]\nthreads: { approval: auto, workspace: local }\n";
  wizard = await openWizard({
    copy: ["integrations/connector.schema.json"],
    files: { "factory/wizard.yaml": wizardYaml(), "factory/projects/demo/project.yaml": project, "integrations/jira/connector.yaml": connector },
  });
  await pickProject(wizard.page);
});

after(async () => {
  await wizard?.close();
});

async function lastLine(text: string, pattern: RegExp): Promise<string> {
  const { page } = wizard;
  const before = await page.getByText(pattern).count();
  await tellLead(page, text);
  for (let i = 0; i < 480 && (await page.getByText(pattern).count()) === before; i++) await page.waitForTimeout(250);
  assert.ok((await page.getByText(pattern).count()) > before, `no answer to "${text}" in 2 minutes; page says:\n${await page.innerText("body")}`);
  return page.getByText(pattern).last().innerText();
}

test("a Jira write tool is off until JIRA_WRITES is on, and Jira alone makes the lethal trio", async () => {
  const args = JSON.stringify({ project: "SHOP", summary: "Invoice export fails" });
  assert.match(await lastLine(`call tool: jira/jira_create_issue ${args}`, /^Tool: /), /Tool: writes are off: set JIRA_WRITES to on in the Connect form/);
  const start = JSON.stringify({ title: "Fix the export", task: "Fix the export" });
  assert.match(await lastLine(`call tool: start_thread ${start}`, /^Tool: /), /Tool: not started: lethal trio/);
});
