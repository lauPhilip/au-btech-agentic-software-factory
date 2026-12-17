// Feature test for the setup window: the real Wizard opens with FACTORY_WIZARD_SETUP=1 and no repo. Step 1 picks a folder (the picker
// answers from FACTORY_WIZARD_PICK): a repo with unsaved changes and one that already has a factory are refused, a clean one is taken.
// Step 2 lists the tools setup needs, uv among them, each found or with a way to get it. Step 3 asks the copier.yml questions and the first
// project's name (taken from the folder) and line, and Next waits until they are all there.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { makeRepo, openWizard, until, type Wizard } from "./wizard.ts";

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
  const clean = plainRepo();
  execFileSync("git", ["remote", "add", "origin", "https://github.com/acme/shop.git"], { cwd: clean });
  const picks = [dirty, makeRepo(), clean];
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
  await page.getByText("Ready. It comes from acme/shop on GitHub.").waitFor();
  await next.click();
  await page.getByRole("heading", { name: "2 Tools" }).waitFor();
  const tools = page.locator(".setup-tools li");
  await tools.first().waitFor();
  const text = (await tools.allTextContents()).join("\n");
  for (const name of ["Node", "npx", "git", "GitHub CLI", "uv"]) assert.match(text, new RegExp(`${name}:`));
  assert.match(text, /git: found/);
});

test("step 3 asks the copier.yml questions and the first project, and Next waits for every answer", async () => {
  const page = wizard.page;
  const next = page.getByRole("button", { name: "Next" });
  await next.click();
  await page.getByRole("heading", { name: "3 Questions" }).waitFor();
  assert.match(await page.getByRole("textbox", { name: "Project name" }).inputValue(), /^setup-repo-/);
  assert.equal(await page.getByRole("combobox", { name: "starting_mode" }).inputValue(), "manual");
  assert.ok(await next.isDisabled());
  await page.getByRole("textbox", { name: "organisation" }).fill("Acme");
  await page.getByRole("textbox", { name: "owner" }).fill("acme-lead");
  await page.getByText("The owner is a GitHub handle or team that starts with @.").waitFor();
  await page.getByRole("textbox", { name: "owner" }).fill("@acme-lead");
  await page.getByRole("textbox", { name: "What the project is for" }).fill("The web shop.");
  await until(
    () => next.isEnabled(),
    (on) => on,
  );
  assert.ok(await next.isEnabled());
});
