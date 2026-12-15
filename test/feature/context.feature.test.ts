// Feature test for the Context box on the Project page: it lists the project's brief, notes and context files with their sizes, fills the
// meter against the 24 KB cap, shows an item's text when picked, and names a context file that is missing.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { openPage, openWizard, pickProject, type Wizard } from "./wizard.ts";

let wizard: Wizard;

before(async () => {
  const project =
    "version: 1\nname: demo\ndescription: A demo project for feature tests.\nrepos: [{ github: example/demo, main: true }]\nreview_by: 2027-03-11\ncontext_files: [rules/team.md, rules/gone.md]\nthreads: { approval: ask, workspace: local }\n";
  const files = {
    "factory/projects/demo/project.yaml": project,
    "factory/projects/demo/notes/release.md": "Release on Friday.\n",
    "rules/team.md": "Team rule: small pull requests.\n",
  };
  wizard = await openWizard({ files });
  await pickProject(wizard.page);
  await openPage(wizard.page, "Project");
});

after(async () => {
  await wizard?.close();
});

test("the Context box lists what the lead gets, with sizes, a meter and problems", async () => {
  const { page } = wizard;
  const items = page.getByRole("list", { name: "Context items" });
  await items.getByRole("button", { name: "rules/team.md" }).waitFor();
  assert.deepEqual(await items.getByRole("button").allInnerTexts(), ["context.md", "factory/projects/demo/notes/release.md", "rules/team.md"]);
  assert.match(await items.innerText(), /Brief · 14 B[\s\S]*Note · 19 B[\s\S]*Context file · 32 B/);
  await page.getByRole("img", { name: "Context: 65 B of 24.0 KB" }).waitFor();
  await page.getByText("Review by 2027-03-11").waitFor();
  assert.match(await page.getByRole("list", { name: "Context problems" }).innerText(), /rules\/gone\.md does not exist/);
  await items.getByRole("button", { name: "rules/team.md" }).click();
  assert.equal(await page.getByLabel("Text of rules/team.md").innerText(), "Team rule: small pull requests.\n");
});
