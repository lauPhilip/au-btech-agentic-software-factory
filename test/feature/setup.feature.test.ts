// Feature test for the setup window: the real Wizard opens with FACTORY_WIZARD_SETUP=1 and no repo. Step 1 picks a folder (the picker
// answers from FACTORY_WIZARD_PICK): a repo with unsaved changes and one that already has a factory are refused, a clean one is taken.
// Step 2 lists the tools setup needs, uv among them, each found or with a way to get it.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { makeRepo, openWizard, type Wizard } from "./wizard.ts";

let wizard: Wizard;

function plainRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "setup-repo-"));
  writeFileSync(join(dir, "README.md"), "# Shop\n");
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["add", "."], { cwd: dir });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init"], { cwd: dir });
  return dir;
}

before(async () => {
  const dirty = plainRepo();
  writeFileSync(join(dirty, "notes.txt"), "not committed\n");
  const picks = [dirty, makeRepo(), plainRepo()];
  wizard = await openWizard({ start: "welcome", env: { FACTORY_WIZARD_SETUP: "1", FACTORY_WIZARD_PICK: picks.join(delimiter) } });
  await wizard.page.waitForSelector("wizard-setup");
});

after(() => wizard?.close());

test("step 1 refuses unsaved changes and a repo that has a factory, then takes a clean repo; step 2 lists the tools with uv", async () => {
  const page = wizard.page;
  const next = page.getByRole("button", { name: "Next" });
  const pick = page.getByRole("button", { name: "Pick a folder" });
  await page.getByRole("heading", { name: "1 Your code" }).waitFor();
  assert.ok(await next.isDisabled());
  await pick.click();
  await page.getByText("The repo has unsaved changes. Commit or stash them first.").waitFor();
  assert.ok(await next.isDisabled());
  await pick.click();
  await page.getByText("This repo already has a factory/ folder. Open it in the Wizard instead.").waitFor();
  assert.ok(await next.isDisabled());
  await pick.click();
  await page.getByText("Ready. It has no GitHub remote yet").waitFor();
  await next.click();
  await page.getByRole("heading", { name: "2 Tools" }).waitFor();
  const tools = page.locator(".setup-tools li");
  await tools.first().waitFor();
  const text = (await tools.allTextContents()).join("\n");
  for (const name of ["Node", "npx", "git", "GitHub CLI", "uv"]) assert.match(text, new RegExp(`${name}:`));
  assert.match(text, /git: found/);
});
