// Feature test for the setup window: the real Wizard opens with FACTORY_WIZARD_SETUP=1 and no repo. Step 1 lists the tools setup needs, uv
// and the GitHub sign-in among them, each found or with a way to get it. Step 2 picks a folder (the picker answers from
// FACTORY_WIZARD_PICK): a repo with unsaved changes and one that already has a factory are refused, a clean one is taken. Step 3 asks the
// copier.yml questions and the first project's name (taken from the folder) and line, and Next waits until they are all there. Step 4 runs
// the setup with the real Copier on this checkout (FACTORY_WIZARD_TEMPLATE), Undo puts the repo back, and a second run passes every step.
// Step 5 lists the agents (fake ones, FACTORY_WIZARD_SETUP_AGENTS), step 6 shows the zones, asks the git name and email a new PC lacks,
// and commits, and Open the Wizard opens the main window on the new factory.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { makeRepo, openWizard, until, type Wizard } from "./wizard.ts";

let wizard: Wizard;
let repo: string;
let gitConfig: string;
const ROOT = resolve(import.meta.dirname, "../..");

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
  repo = clean;
  gitConfig = join(mkdtempSync(join(tmpdir(), "git-home-")), ".gitconfig");
  writeFileSync(gitConfig, "");
  const picks = [dirty, makeRepo(), clean];
  const env = {
    FACTORY_WIZARD_SETUP: "1",
    FACTORY_WIZARD_PICK: picks.join(delimiter),
    FACTORY_WIZARD_TEMPLATE: ROOT,
    FACTORY_WIZARD_TEMPLATE_REF: "HEAD",
    FACTORY_WIZARD_SETUP_AGENTS: makeRepo(),
    GIT_CONFIG_GLOBAL: gitConfig,
    GIT_CONFIG_NOSYSTEM: "1",
  };
  wizard = await openWizard({ start: "welcome", env });
  await wizard.page.waitForSelector("wizard-setup");
});

after(() => wizard?.close());

test("step 1 lists the tools with uv first, since a clean PC has none; step 2 refuses unsaved changes and a repo that has a factory, then takes a clean repo", async () => {
  const page = wizard.page;
  const next = page.getByRole("button", { name: "Next" });
  await page.getByRole("heading", { name: "1 Tools" }).waitFor();
  const tools = page.locator(".setup-tools li");
  await tools.first().waitFor();
  const text = (await tools.allTextContents()).join("\n");
  for (const name of ["Node", "npx", "git", "GitHub CLI", "uv"]) assert.match(text, new RegExp(`${name}:`));
  assert.match(text, /git: found/);
  assert.match(text, /GitHub sign-in: (signed in|Sign in so the Wizard can clone)/);
  await next.click();
  const pick = page.getByRole("button", { name: "Pick a folder" });
  await page.getByRole("heading", { name: "2 Your code" }).waitFor();
  assert.ok(await next.isDisabled());
  await pick.click();
  await page.getByText("The repo has unsaved changes. Commit or stash them first.").waitFor();
  assert.ok(await next.isDisabled());
  await pick.click();
  await page.getByText("This repo already has a factory/ folder. Open it in the Wizard instead.").waitFor();
  assert.ok(await next.isDisabled());
  await pick.click();
  await page.getByText("Ready. It comes from acme/shop on GitHub.").waitFor();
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

test("step 4 runs the setup with Copier, Undo puts the repo back, and a second run passes every step", async () => {
  const page = wizard.page;
  const next = page.getByRole("button", { name: "Next" });
  await next.click();
  await page.getByRole("heading", { name: "4 Set up" }).waitFor();
  await page.getByRole("button", { name: "Set up", exact: true }).click();
  const log = page.getByRole("log", { name: "Setup log" });
  await page.getByText("Done. Every step passed.").waitFor({ timeout: 180_000 });
  const text = await log.textContent();
  for (const line of [
    "✓ Make branch factory-setup",
    "✓ Copy the factory with Copier",
    "✓ Add the factory CLI (skipped)",
    "✓ Add the first project",
    "✓ Run every check",
  ])
    assert.ok(text?.includes(line), `${line}\n${text}`);
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Set up", exact: true }).waitFor();
  assert.equal(execFileSync("git", ["status", "--porcelain"], { cwd: repo, encoding: "utf8" }), "");
  assert.equal(execFileSync("git", ["branch", "--list", "factory-setup"], { cwd: repo, encoding: "utf8" }), "");
  await page.getByRole("button", { name: "Set up", exact: true }).click();
  await page.getByText("Done. Every step passed.").waitFor({ timeout: 180_000 });
});

test("step 5 lists the factory's agents, step 6 shows the zones, asks the git name and email a new PC lacks, and commits, and Open the Wizard opens the new factory", async () => {
  const page = wizard.page;
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("heading", { name: "5 Agent" }).waitFor();
  await page.getByRole("combobox", { name: "Agent for the project" }).locator("option", { hasText: "claude" }).waitFor({ state: "attached" });
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("heading", { name: "6 Check and share" }).waitFor();
  await page.locator(".setup-zones").getByText("@acme-lead").first().waitFor();
  await page.getByText("git needs your name and email for the commit.").waitFor();
  await page.getByRole("textbox", { name: "Your name" }).fill("Ada");
  await page.getByRole("textbox", { name: "Your email" }).fill("ada@example.com");
  await page.getByRole("button", { name: "Commit only" }).click();
  await page.getByText("Committed on factory-setup.").waitFor();
  const message = execFileSync("git", ["log", "-1", "--format=%B"], { cwd: repo, encoding: "utf8" });
  assert.match(message, /^\(add\): factory setup from Factory Wizard/);
  assert.match(message, /Co-authored-by: Ada <ada@example.com>/);
  assert.match(readFileSync(gitConfig, "utf8"), /email = ada@example.com/);
  const opened = wizard.app.waitForEvent("window");
  await page.getByRole("button", { name: "Open the Wizard" }).click();
  const main = await opened;
  await main.waitForSelector("wizard-app");
  await main
    .locator(".appbar")
    .getByRole("option", { name: /^setup-repo-/ })
    .waitFor({ state: "attached" });
});
