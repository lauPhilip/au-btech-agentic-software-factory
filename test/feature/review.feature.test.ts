// Feature tests for the Rules page, opened from the Desktop (level names and what agents may do) and for reviewing a thread: the lead starts a thread that writes a proposal, the person sees the changed
// file with its zone and level, sees the rule checks that the Wizard's own factory CLI ran (the repo has no package.json), approves the proposal with a note, and marks the thread done, which the lead hears in a report.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { openWizard, type Wizard } from "./wizard.ts";

const AUTONOMY = "version: 1\ndefault_level: 1\nzones:\n  - name: specs\n    paths: [\"specs/**\"]\n    level: 3\n";
let wizard: Wizard;

before(async () => {
  wizard = await openWizard({ approval: "auto", copy: ["factory"], files: { "factory/autonomy.yaml": AUTONOMY } });
  await wizard.page.getByRole("button", { name: "demo", exact: true }).click();
});

after(async () => {
  await wizard?.close();
});

test("the Rules page shows each zone of the autonomy map with its level", async () => {
  const { page } = wizard;
  await page.getByRole("navigation", { name: "Taskbar" }).getByRole("button", { name: "Desktop" }).click();
  await page.getByRole("group", { name: "Pages" }).getByRole("button", { name: "Rules" }).click();
  await page.getByText("Default level 1.", { exact: false }).waitFor();
  await page.getByRole("row", { name: /specs/ }).getByLabel("level 3 of 5").waitFor();
  await page.getByText("That is intern.", { exact: false }).waitFor();
  await page.getByRole("columnheader", { name: "Agents may" }).waitFor();
  await page.getByRole("row", { name: /specs/ }).getByText("3 developer").waitFor();
  await page.getByRole("button", { name: "Close Rules" }).click();
  await page.getByRole("group", { name: "Pages" }).getByRole("button", { name: "Workbench" }).click();
});

test("a thread's changed files show with their zone, level and commit state", async () => {
  const { page } = wizard;
  await page.getByRole("button", { name: "Start lead for demo" }).click();
  await page.getByRole("textbox", { name: "Message the lead" }).fill("start thread: write a proposal");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("Thread: started.").waitFor();
  await page.getByRole("list", { name: "Threads" }).getByRole("button", { name: /write a proposal/ }).click();
  const pane = page.getByRole("region", { name: "Thread" });
  await pane.getByText("Done: write a proposal").waitFor();
  await pane.getByRole("tab", { name: "Diff and checks" }).click();
  const files = pane.getByRole("list", { name: "Changed files" });
  await files.getByText("specs/demo-change/proposal.md").waitFor();
  await files.getByText("specs:3").waitFor();
  await files.getByText("uncommitted").waitFor();
  const checks = pane.getByRole("list", { name: "Checks" });
  await checks.getByText("✓ factory-cli").waitFor();
  await checks.getByText("This repo has no factory CLI installed, so the Wizard's own copy ran.").waitFor();
  await checks.getByText(/^✓ pr-size/).waitFor();
});

test("approving the proposal writes the status in the worktree and tells the agent", async () => {
  const { page, repo } = wizard;
  const pane = page.getByRole("region", { name: "Thread" });
  await pane.getByRole("tab", { name: "Proposal" }).click();
  await pane.getByText("specs/demo-change/proposal.md").waitFor();
  await pane.getByRole("textbox", { name: "Note" }).fill("looks good");
  await pane.getByRole("button", { name: "Approve", exact: true }).click();
  await pane.getByRole("tab", { name: "Agent" }).click();
  await pane.getByText(/Done: A person approved the proposal/).waitFor();
  const worktrees = join(repo, ".factory/worktrees");
  const [tree] = readdirSync(worktrees);
  assert.match(readFileSync(join(worktrees, tree, "specs/demo-change/proposal.md"), "utf8"), /^- \*\*Status:\*\* approved$/m);
});

test("marking the thread done closes it and the lead gets a report", async () => {
  const { page } = wizard;
  await page.getByRole("region", { name: "Thread" }).getByRole("button", { name: "Done", exact: true }).click();
  await page.locator(".card--report", { hasText: 'Thread "write a proposal" is now done' }).waitFor();
});
