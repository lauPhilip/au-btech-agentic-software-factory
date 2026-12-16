// Feature test for the Context box on the Project page: it lists the project's brief, notes and context files with their sizes, fills the
// meter against the 24 KB cap, shows an item's text when picked, and names a context file that is missing. You add, edit and remove notes,
// my notes and context files, Save is off over the cap, and Mark reviewed moves the review date. Share, with a fake gh first on PATH and
// a bare origin, refuses one changed file, then shows the loading ticker on the button while it pushes a context branch and links the draft pull request and the issue (not on Windows).
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { openPage, openWizard, pickProject, type Wizard } from "./wizard.ts";

let wizard: Wizard;
const fake = mkdtempSync(join(tmpdir(), "context-gh-"));
const ghLog = join(fake, "gh.log");

before(async () => {
  const project =
    "version: 1\nname: demo\ndescription: A demo project for feature tests.\nrepos: [{ github: example/demo, main: true }]\nreview_by: 2027-03-11\ncontext_files: [rules/team.md, rules/gone.md]\nthreads: { approval: ask, workspace: local }\n";
  const files = {
    "factory/projects/demo/project.yaml": project,
    "factory/projects/demo/notes/release.md": "Release on Friday.\n",
    "rules/team.md": "Team rule: small pull requests.\n",
  };
  mkdirSync(join(fake, "bin"));
  writeFileSync(
    join(fake, "bin/gh"),
    `#!/bin/sh\necho "$1 $2" >> "${ghLog}"\nif [ "$1" = issue ]; then echo https://github.com/example/demo/issues/5; else echo https://github.com/example/demo/pull/6; fi\n`,
  );
  chmodSync(join(fake, "bin/gh"), 0o755);
  const path = process.env.PATH;
  process.env.PATH = `${join(fake, "bin")}${delimiter}${path}`;
  wizard = await openWizard({ files });
  process.env.PATH = path;
  execFileSync("git", ["clone", "-q", "--bare", wizard.repo, join(fake, "origin.git")]);
  for (const args of [
    ["remote", "add", "origin", join(fake, "origin.git")],
    ["config", "user.name", "Ann"],
    ["config", "user.email", "ann@example.com"],
  ])
    execFileSync("git", ["-C", wizard.repo, ...args]);
  await pickProject(wizard.page);
  await openPage(wizard.page, "Project");
});

after(async () => {
  await wizard?.close();
  rmSync(fake, { recursive: true, force: true });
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

test(
  "Share refuses one changed file, then opens an issue and a draft pull request with the context changes",
  { skip: process.platform === "win32" },
  async () => {
    const { page } = wizard;
    await page.getByRole("button", { name: "Share" }).click();
    await page
      .getByRole("alert")
      .getByText(/Not shared: only factory\/projects\/demo\/project.yaml changed/)
      .waitFor();
    await add("note", "Plan");
    await page.getByLabel("Text of factory/projects/demo/notes/plan.md").waitFor();
    await page.evaluate(() => {
      const w = window as unknown as { busy: string[] };
      w.busy = [];
      new MutationObserver(() => {
        for (const b of document.querySelectorAll("button[aria-busy=true]")) w.busy.push(`${b.textContent?.trim()}|${b.querySelectorAll(".tick b").length}`);
      }).observe(document.body, { childList: true, subtree: true, attributes: true });
    });
    await page.getByRole("button", { name: "Share" }).click();
    const status = page.getByRole("status").filter({ hasText: "Shared 2 files" });
    await status.waitFor({ timeout: 30_000 });
    assert.equal(await status.getByRole("link", { name: "draft pull request" }).getAttribute("href"), "https://github.com/example/demo/pull/6");
    assert.deepEqual(
      readFileSync(ghLog, "utf8")
        .split("\n")
        .filter((l) => /^(issue|pr) /.test(l)),
      ["issue create", "pr create"],
    );
    assert.ok(
      (await page.evaluate(() => (window as unknown as { busy: string[] }).busy)).includes("Sharing|3"),
      "Share shows the loading ticker while it works",
    );
    const files = execFileSync("git", ["--git-dir", join(fake, "origin.git"), "diff", "--name-only", "HEAD", "context/demo-5"], { encoding: "utf8" });
    assert.deepEqual(files.trim().split("\n"), ["factory/projects/demo/notes/plan.md", "factory/projects/demo/project.yaml"]);
  },
);
