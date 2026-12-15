// Feature test for company script tools: a project lists a script connector, the Wizard gives the lead its MCP server on the factory CLI
// that ships with the Wizard, and the fake lead calls the script tool through it. A bad input is refused before the script runs.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { openWizard, pickProject, tellLead, wizardYaml, type Wizard } from "./wizard.ts";

const connector = `name: erp
description: ERP reports from our own scripts
owner: "@ada"
environment: sandbox
status: draft
run: { command: factory, args: [integrations, serve, erp] }
hosts: []
secrets: []
tools: { read: [erp_stock_level], write: [], irreversible: [], deny: [] }
`;
const tools = `tools:
  - name: erp_stock_level
    description: Stock on hand for one item
    run: [${JSON.stringify(process.execPath)}, -e, "console.log(JSON.stringify({ item: process.argv[1], on_hand: 42 }))", "--", "{item}"]
    inputs:
      item: { type: string, description: Item number, pattern: "[A-Z0-9-]{1,20}" }
`;
let wizard: Wizard;

before(async () => {
  const project =
    "version: 1\nname: demo\ndescription: A demo project.\nrepos: [{ github: example/demo, main: true }]\nconnectors: [erp]\nthreads: { approval: auto, workspace: local }\n";
  wizard = await openWizard({
    copy: ["integrations/scripts.schema.json"],
    files: {
      "factory/wizard.yaml": wizardYaml(),
      "factory/projects/demo/project.yaml": project,
      "integrations/erp/connector.yaml": connector,
      "integrations/erp/tools.yaml": tools,
    },
  });
  await pickProject(wizard.page);
});

after(async () => {
  await wizard?.close();
});

async function call(args: object): Promise<string> {
  const { page } = wizard;
  const before = await page.getByText(/^Tool: /).count();
  await tellLead(page, `call tool: erp/erp_stock_level ${JSON.stringify(args)}`);
  for (let i = 0; i < 120 && (await page.getByText(/^Tool: /).count()) === before; i++) await page.waitForTimeout(250);
  return page
    .getByText(/^Tool: /)
    .last()
    .innerText();
}

test("the lead calls a company script tool, and a bad input never reaches the script", async () => {
  assert.match(await call({ item: "A-100" }), /Tool: \{"item":"A-100","on_hand":42\}/);
  assert.match(await call({ item: "A-100 && del *" }), /Tool: refused: item does not match/);
});
