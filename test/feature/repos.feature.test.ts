// Feature test for a project with several repos: the real Wizard shows each repo on the Project page with its about line and its state on this
// machine. The checkouts file is written into the app's data folder after start, then the window reloads, as when a person links a repo.
// The lead then starts a thread in the linked repo, whose worktree lands in that repo, and a read-only repo takes no thread. Link folder, Clone and
// Unlink use the folder dialog (stubbed in the main process) and a fake gh on PATH that makes the clone. The Classify station then lists
// issues from every linked repo and labels the one in the repo the lead names (not on Windows, where the Wizard runs gh without a shell).
import { after, before, test } from "node:test";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { openPage, openWizard, pickProject, tellLead, type Wizard } from "./wizard.ts";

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
let bin: string;

function fakeGh(): string {
  const bin = mkdtempSync(join(tmpdir(), "wizard-gh-"));
  const script = `import { execFileSync } from "node:child_process"; import { appendFileSync, mkdirSync, writeFileSync } from "node:fs"; import { basename, join } from "node:path";
const [what, verb, ...rest] = process.argv.slice(2);
appendFileSync(join(import.meta.dirname, "gh.log"), \`\${basename(process.cwd())} \${what} \${verb} \${rest.join(" ")}\\n\`);
if (what === "issue" && verb === "list") console.log(JSON.stringify([{ number: 1, title: "Issue in " + basename(process.cwd()), body: "### Done when\\n\\n- It works.", labels: [] }]));
else if (what === "repo" && verb === "clone") {
  const dest = rest[1]; mkdirSync(join(dest, "factory"), { recursive: true }); writeFileSync(join(dest, "factory/wizard.yaml"), "agent: claude\\n");
  execFileSync("git", ["init", "-q"], { cwd: dest });
} else if (what !== "label" && !(what === "issue" && verb === "edit")) process.exit(1);`;
  writeFileSync(join(bin, "gh.mjs"), script);
  writeFileSync(join(bin, "gh"), `#!/bin/sh\nexec node "$(dirname "$0")/gh.mjs" "$@"\n`);
  chmodSync(join(bin, "gh"), 0o755);
  writeFileSync(join(bin, "gh.cmd"), `@node "%~dp0gh.mjs" %*\r\n`);
  return bin;
}

before(async () => {
  bin = fakeGh();
  process.env.PATH = `${bin}${delimiter}${process.env.PATH}`;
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
  await pickProject(wizard.page);
});

after(async () => {
  await wizard?.close();
});

test("the Project page lists each repo with its about line and its state on this machine", async () => {
  await openPage(wizard.page, "Project");
  const repos = wizard.page.locator("ul.repos");
  const row = (name: string) => repos.locator("li", { hasText: name });
  await row("example/demo").getByText("linked", { exact: true }).waitFor();
  await row("example/demo").getByText("Home repo with the project.").waitFor();
  await row("example/web").getByText("linked", { exact: true }).waitFor();
  await row("example/web").getByText("Storefront in TypeScript.").waitFor();
  await row("example/billing").getByText("read only", { exact: true }).waitFor();
  await row("example/billing").getByText("threads cannot start there", { exact: false }).waitFor();
  await row("example/api").getByText("not linked", { exact: true }).waitFor();
  await openPage(wizard.page, "Workbench");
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

test("Link folder, Clone and Unlink set where a repo is checked out", async () => {
  const { app, page } = wizard;
  await openPage(page, "Project");
  const rows = page.locator("ul.repos");
  const api = mkdtempSync(join(tmpdir(), "wizard-api-"));
  mkdirSync(join(api, "factory"));
  execFileSync("git", ["init", "-q"], { cwd: api });
  await app.evaluate(({ dialog }, path) => void (dialog.showOpenDialogSync = () => [path]), api);
  await page.getByRole("button", { name: "Link folder example/api" }).click();
  await rows.locator("li", { hasText: "example/api" }).getByText("linked", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Unlink example/api" }).click();
  await rows.locator("li", { hasText: "example/api" }).getByText("not linked", { exact: true }).waitFor();
  const parent = mkdtempSync(join(tmpdir(), "wizard-parent-"));
  await app.evaluate(({ dialog }, path) => void (dialog.showOpenDialogSync = () => [path]), parent);
  await page.getByRole("button", { name: "Clone example/api" }).click();
  await rows.locator("li", { hasText: "example/api" }).getByText("linked", { exact: true }).waitFor();
  assert.deepEqual(readdirSync(join(parent, "api")).sort(), [".git", "factory"]);
  await openPage(page, "Workbench");
});

test("the Classify station lists issues from every linked repo and labels the issue in the named repo", { skip: process.platform === "win32" }, async () => {
  const { page, repo } = wizard;
  await tellLead(page, "call tool: list_new_issues {}");
  const name = (path: string) => path.split(/[\\/]/).at(-1);
  await page.getByText(`Issue in ${name(web)}`, { exact: false }).first().waitFor();
  await page.getByText(`Issue in ${name(repo)}`, { exact: false }).first().waitFor();
  await tellLead(page, 'call tool: classify_issue {"issue": 1, "verdict": "ready", "labels": ["bug"], "reason": "Clear.", "repo": "example/web"}');
  await page.getByText("Tool: issue #1: ready, labels bug, factory").waitFor();
  const edits = readFileSync(join(bin, "gh.log"), "utf8").split("\n").filter((l) => l.includes("issue edit"));
  assert.deepEqual(edits, [`${name(web)} issue edit 1 --add-label bug,factory`]);
});
