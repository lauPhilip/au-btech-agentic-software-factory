// Feature test for a project with several repos: the real Wizard shows each repo in the Project tab with its about line and its state on this
// machine. The checkouts file is written into the app's data folder after start, then the window reloads, as when a person links a repo.
// The lead then starts a thread in the linked repo, whose worktree lands in that repo, and a read-only repo takes no thread.
import { after, before, test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openWizard, tellLead, type Wizard } from "./wizard.ts";

const PROJECT = [
  "version: 1",
  "name: demo",
  "description: A shop spread over several repos.",
  "repos:",
  "  - { github: example/demo, main: true, about: Home repo with the project. }",
  "  - { github: example/web, about: Storefront in TypeScript. }",
  "  - { github: example/billing, about: Billing on COBOL. }",
  "  - { github: example/api }",
  "threads:",
  "  approval: auto",
  "  workspace: local",
  "",
].join("\n");
let wizard: Wizard;
let web: string;

before(async () => {
  wizard = await openWizard({ files: { "factory/projects/demo/project.yaml": PROJECT } });
  web = mkdtempSync(join(tmpdir(), "wizard-web-"));
  mkdirSync(join(web, "factory"));
  writeFileSync(join(web, "factory/wizard.yaml"), "branch_prefix: web/\n");
  execFileSync("git", ["init", "-q"], { cwd: web });
  execFileSync("git", ["add", "."], { cwd: web });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init"], { cwd: web });
  const billing = mkdtempSync(join(tmpdir(), "wizard-billing-"));
  const data = await wizard.app.evaluate(({ app }) => app.getPath("userData"));
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, "checkouts.json"), JSON.stringify({ repos: { "example/web": web, "example/billing": billing } }));
  await wizard.page.reload();
  await wizard.page.getByRole("button", { name: "demo", exact: true }).click();
});

after(async () => {
  await wizard?.close();
});

test("the Project tab lists each repo with its about line and its state on this machine", async () => {
  const repos = wizard.page.locator("ul.repos");
  const row = (name: string) => repos.locator("li", { hasText: name });
  await row("example/demo").getByText("linked", { exact: true }).waitFor();
  await row("example/demo").getByText("Home repo with the project.").waitFor();
  await row("example/web").getByText("linked", { exact: true }).waitFor();
  await row("example/web").getByText("Storefront in TypeScript.").waitFor();
  await row("example/billing").getByText("read only", { exact: true }).waitFor();
  await row("example/billing").getByText("threads cannot start there", { exact: false }).waitFor();
  await row("example/api").getByText("not linked", { exact: true }).waitFor();
});

test("the lead starts a thread in a linked repo, and a read-only repo takes none", async () => {
  const { page } = wizard;
  await tellLead(page, "start thread in example/billing: fix the invoice total");
  await page.getByText("Thread: not started (not started: example/billing has no factory/ folder, so it is read only", { exact: false }).waitFor();
  await tellLead(page, "start thread in example/web: fix the footer");
  await page.getByText("Thread: started.").waitFor();
  await page.getByRole("list", { name: "Threads" }).getByRole("button", { name: /fix the footer/ }).waitFor();
  const trees = readdirSync(join(web, ".factory/worktrees"));
  assert.equal(trees.length, 1);
  assert.match(trees[0], /^web-fix-the-footer/);
});
