// Feature test for a hand-written project.yaml with only version, name, description, agent and repos (no threads, no context.md): the real
// Wizard shows its Project page with the default thread settings instead of a blank page.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { makeRepo, openPage, openWizard, pickProject, type Wizard } from "./wizard.ts";

let wizard: Wizard;

before(async () => {
  const short = "version: 1\nname: short\ndescription: Written by hand.\nagent: claude\nrepos:\n  - github: example/short\n    main: true\n";
  wizard = await openWizard({ dir: makeRepo({ files: { "factory/projects/short/project.yaml": short } }) });
});

after(() => wizard?.close());

test("a project.yaml without threads or context.md still shows its Project page", async () => {
  const { page } = wizard;
  await pickProject(page, "short");
  await openPage(page, "Project");
  await page.getByText("Written by hand.").waitFor();
  assert.match(await page.getByText(/New threads:/).innerText(), /New threads: ask me first\.\s+Run: local\. Max open: no limit\./);
});
