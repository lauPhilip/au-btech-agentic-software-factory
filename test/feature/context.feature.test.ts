// Feature test for the Context box on the Project page: it lists the project's brief, notes and context files with their sizes, fills the
// meter against the 24 KB cap, shows an item's text when picked, and names a context file that is missing. You add, edit and remove notes,
// my notes and context files, Save is off over the cap, and Mark reviewed moves the review date.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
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
  assert.equal(await page.getByLabel("Text of rules/team.md").inputValue(), "Team rule: small pull requests.\n");
  await page.getByText("A repo file. Edit it in your editor").waitFor();
});

async function add(kind: string, name: string): Promise<void> {
  const form = wizard.page.getByRole("form", { name: "Add context" });
  await form.getByRole("combobox", { name: "Kind" }).selectOption(kind);
  await form.getByRole("textbox", { name: "Name or path" }).fill(name);
  await form.getByRole("button", { name: "Add" }).click();
}

test("add, edit and remove a note, a my note and a context file; Save is off over the cap; Mark reviewed", async () => {
  const { page, repo } = wizard;
  const items = page.getByRole("list", { name: "Context items" });
  await add("note", "Freeze");
  const text = page.getByLabel("Text of factory/projects/demo/notes/freeze.md");
  await text.fill("Code freeze on Friday.");
  await page.getByRole("button", { name: "Save" }).click();
  await items.getByText("Note · 23 B").waitFor();
  assert.equal(readFileSync(join(repo, "factory/projects/demo/notes/freeze.md"), "utf8"), "Code freeze on Friday.\n");
  await text.fill("x".repeat(9000));
  await page
    .getByRole("alert")
    .getByText(/keep each item under 8 KB/)
    .waitFor();
  assert.ok(await page.getByRole("button", { name: "Save" }).isDisabled());
  await page.getByRole("button", { name: "Remove" }).click();
  await items.getByRole("button", { name: "factory/projects/demo/notes/freeze.md" }).waitFor({ state: "detached" });
  assert.ok(!existsSync(join(repo, "factory/projects/demo/notes/freeze.md")));

  await add("mine", "Away");
  await page.getByLabel("Text of away.md").waitFor();
  await items.getByText("My note · 7 B · only on this PC").waitFor();
  assert.ok(!existsSync(join(repo, "factory/projects/demo/notes/away.md")));

  await add("file", "docs/none.md");
  await page.getByText(/Not saved: docs\/none.md does not exist/).waitFor();
  await add("file", "rules/team.md");
  await page.getByText(/Not saved: rules\/team.md is already a context file/).waitFor();

  await page.getByRole("button", { name: "Mark reviewed" }).click();
  await page
    .getByText(/Review by 20\d\d-\d\d-\d\d/)
    .filter({ hasNotText: "2027-03-11" })
    .waitFor();
  assert.doesNotMatch(readFileSync(join(repo, "factory/projects/demo/project.yaml"), "utf8"), /review_by: 2027-03-11/);
});
