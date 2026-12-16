// Feature test for a project with several repos: the real Wizard shows each repo on the Project page with its about line and its state on this
// machine. The checkouts file is written into the app's data folder after start, then the window reloads, as when a person links a repo.
// The lead then starts a thread in the linked repo, whose worktree lands in that repo, and a read-only repo takes no thread. Link folder, Clone and
// Unlink use the folder dialog (stubbed in the main process) and a fake gh on PATH that makes the clone. The Classify station then lists
// issues from every linked repo and labels the one in the repo the lead names. Two threads with one change name open pull requests that link
// each other. The API part waits on the web part, so its body has a Depends-On line, and an order that loops is refused. When the web part
// merges, the Wizard re-runs the API part's depends-on check. The event log names the repo of each thread event. The gh steps skip Windows,
// where the Wizard runs gh without a shell.
import { after, before, test } from "node:test";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { openPage, openWizard, pickProject, tellLead, until, wizardYaml, type Wizard } from "./wizard.ts";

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
const OK = `checks:\n  - { name: lint, run: ${JSON.stringify(`"${process.execPath}" -e ""`)} }\n`;
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" });
let wizard: Wizard;
let web: string;
let bin: string;

function withOrigin(repo: string): void {
  const origin = mkdtempSync(join(tmpdir(), "wizard-origin-"));
  git(origin, "init", "-q", "--bare");
  git(repo, "remote", "add", "origin", origin);
}

function fakeGh(): string {
  const bin = mkdtempSync(join(tmpdir(), "wizard-gh-"));
  const script = `import { execFileSync } from "node:child_process"; import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"; import { basename, join } from "node:path";
const [what, verb, ...rest] = process.argv.slice(2);
appendFileSync(join(import.meta.dirname, "gh.log"), \`\${basename(process.cwd())} \${what} \${verb} \${rest.join(" ")}\\n\`);
if (what === "issue" && verb === "list") console.log(JSON.stringify([{ number: 1, title: "Issue in " + basename(process.cwd()), body: "### Done when\\n\\n- It works.", labels: [] }]));
else if (what === "pr" && verb === "create") console.log("https://github.com/example/shop/pull/" + (readFileSync(join(import.meta.dirname, "gh.log"), "utf8").split(" pr create ").length - 1));
else if (what === "repo" && verb === "clone") {
  const dest = rest[1]; mkdirSync(join(dest, "factory"), { recursive: true }); writeFileSync(join(dest, "factory/wizard.yaml"), "agent: claude\\n");
  execFileSync("git", ["init", "-q"], { cwd: dest });
} else if (what === "api" && ["/pulls/", "actions/runs"].some((p) => (verb === "-X" ? rest[1] : verb).includes(p))) {
  const path = verb === "-X" ? rest[1] : verb;
  if (path.includes("actions/runs?")) console.log("77");
  else if (path.includes("/pulls/")) console.log(rest.includes(".head.sha") ? "abc" : String(path.endsWith("/pulls/1")));
} else if (what !== "label" && !(what === "issue" && verb === "edit") && !(what === "pr" && verb === "comment")) process.exit(1);`;
  writeFileSync(join(bin, "gh.mjs"), script);
  writeFileSync(join(bin, "gh"), `#!/bin/sh\nexec node "$(dirname "$0")/gh.mjs" "$@"\n`);
  chmodSync(join(bin, "gh"), 0o755);
  writeFileSync(join(bin, "gh.cmd"), `@node "%~dp0gh.mjs" %*\r\n`);
  return bin;
}

before(async () => {
  bin = fakeGh();
  process.env.FACTORY_WIZARD_MERGE_WATCH_MS = "1000";
  process.env.PATH = `${bin}${delimiter}${process.env.PATH}`;
  wizard = await openWizard({ files: { "factory/projects/demo/project.yaml": PROJECT, "factory/wizard.yaml": wizardYaml() + OK } });
  withOrigin(wizard.repo);
  web = mkdtempSync(join(tmpdir(), "wizard-web-"));
  mkdirSync(join(web, "factory"));
  writeFileSync(join(web, "factory/wizard.yaml"), `branch_prefix: web/\n${OK}`);
  execFileSync("git", ["init", "-q"], { cwd: web });
  execFileSync("git", ["add", "."], { cwd: web });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init"], { cwd: web });
  withOrigin(web);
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
  await page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /fix the footer/ })
    .waitFor();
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
  await page
    .getByText(`Issue in ${name(web)}`, { exact: false })
    .first()
    .waitFor();
  await page
    .getByText(`Issue in ${name(repo)}`, { exact: false })
    .first()
    .waitFor();
  await tellLead(page, 'call tool: classify_issue {"issue": 1, "verdict": "ready", "labels": ["bug"], "reason": "Clear.", "repo": "example/web"}');
  await page.getByText("Tool: issue #1: ready, labels bug, factory").waitFor();
  const edits = readFileSync(join(bin, "gh.log"), "utf8")
    .split("\n")
    .filter((l) => l.includes("issue edit"));
  assert.deepEqual(edits, [`${name(web)} issue edit 1 --add-label bug,factory`]);
});

async function openPr(task: string, repo: string): Promise<void> {
  const { page } = wizard;
  await page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: new RegExp(task) })
    .click();
  const pane = page.getByRole("region", { name: "Thread" });
  await pane.getByRole("tab", { name: "Agent" }).click();
  await pane.getByText(`Done: ${task}`).first().waitFor();
  const trees = join(repo, ".factory/worktrees");
  const tree = join(
    trees,
    readdirSync(trees).find((t) => t.includes(task.split(" ").at(-1)!))!,
  );
  writeFileSync(join(tree, "checkout.md"), "Checkout\n");
  git(tree, "add", ".");
  git(tree, "commit", "-qm", "(add): checkout");
  await pane.getByRole("tab", { name: "Diff and checks" }).click();
  await pane.getByRole("button", { name: "Refresh", exact: true }).click();
  await pane.getByRole("button", { name: "Run all checks" }).click();
  await pane.getByText("Ready for a draft PR").waitFor();
  await pane.getByRole("button", { name: "Open draft PR" }).click();
  await pane.getByLabel("Reason to open without proof").fill("docs only");
  await pane.getByRole("button", { name: "Open anyway" }).click();
  await pane.getByText("Draft PR opened").waitFor();
}

test("two threads with one change name open pull requests that link each other, in merge order", { skip: process.platform === "win32" }, async () => {
  const { page, repo } = wizard;
  await tellLead(page, "start thread in example/web as checkout: add the checkout button");
  await page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /checkout button/ })
    .waitFor();
  await tellLead(page, "start thread in example/demo as checkout after example/web: add the checkout api");
  await page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /checkout api/ })
    .waitFor();
  await tellLead(page, "start thread in example/web as checkout after example/demo: add a loop");
  await page.getByText("that order makes a loop back to example/web", { exact: false }).waitFor();
  await openPr("add the checkout button", web);
  await openPr("add the checkout api", repo);
  const log = readFileSync(join(bin, "gh.log"), "utf8");
  const creates = log.split(/^(?=\S+ pr create)/m).filter((l) => l.includes(" pr create "));
  assert.equal(creates.length, 2);
  assert.match(creates[1], /## Linked change: checkout[\s\S]*- example\/web: https:\/\/github.com\/example\/shop\/pull\/1/);
  assert.match(creates[1], /Depends-On: https:\/\/github.com\/example\/shop\/pull\/1/);
  assert.doesNotMatch(creates[0], /Depends-On/);
  const events = readdirSync(join(repo, ".factory/wizard"))
    .filter((f) => f.endsWith(".jsonl"))
    .flatMap((f) =>
      readFileSync(join(repo, ".factory/wizard", f), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l)),
    );
  const opened = events.filter((e) => e.type === "pr.opened").map((e) => e.repo);
  assert.deepEqual(opened.sort(), ["example/demo", "example/web"]);
  assert.match(
    log,
    /pr comment https:\/\/github.com\/example\/shop\/pull\/1 --body Linked change checkout: the part in example\/demo is https:\/\/github.com\/example\/shop\/pull\/2\./,
  );
  const reran = await until(
    async () => readFileSync(join(bin, "gh.log"), "utf8"),
    (text) => text.includes("pr comment https://github.com/example/shop/pull/2 --body example/web merged"),
    30_000,
  );
  assert.match(reran, /api -X POST repos\/example\/shop\/actions\/runs\/77\/rerun/);
  assert.match(
    reran,
    /pr comment https:\/\/github.com\/example\/shop\/pull\/2 --body example\/web merged \(https:\/\/github.com\/example\/shop\/pull\/1\), so Factory Wizard re-ran the depends-on check\./,
  );
});
