// Feature tests for the Wizard's check runner: after a thread's turn the checks from wizard.yaml run in its worktree, the Diff and checks
// tab shows each result and the commit they ran on, and an edit after the run makes them show as out of date. After a turn only related
// tests run; "Run all checks" runs the full suite. Runs the real app with the fake agent.
import { after, before, test } from "node:test";
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openWizard, wizardYaml, type Wizard } from "./wizard.ts";

const node = (code: string) => JSON.stringify(`"${process.execPath}" -e "${code}"`);
const CHECKS = [
  "checks:",
  `  - { name: lint, run: ${node("console.log('lint ok')")} }`,
  `  - { name: tests, run: ${node("console.log('2 tests failed'); process.exit(1)")}, related: ${node("")} }`,
  "",
].join("\n");
let wizard: Wizard;

before(async () => {
  wizard = await openWizard({ approval: "auto", files: { "factory/wizard.yaml": wizardYaml() + CHECKS } });
  await wizard.page.getByRole("button", { name: "demo", exact: true }).click();
});

after(async () => {
  await wizard?.close();
});

const pane = () => wizard.page.getByRole("region", { name: "Thread" });
const checks = () => pane().getByRole("list", { name: "Checks" });

test("after a turn only related tests run, and the tab says so", async () => {
  const { page } = wizard;
  await page.getByRole("button", { name: "Start lead for demo" }).click();
  await page.getByRole("textbox", { name: "Message the lead" }).fill("start thread: check my work");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("Thread: started.").waitFor();
  await page.getByRole("list", { name: "Threads" }).getByRole("button", { name: /check my work/ }).click();
  await pane().getByText("Done: check my work", { exact: true }).waitFor();
  await pane().getByRole("tab", { name: "Diff and checks" }).click();
  await checks().getByText("✓ lint").waitFor();
  await checks().getByText("no tests import the changed files").waitFor();
  await checks().getByText(/^At commit [0-9a-f]{7}, related tests only$/).waitFor();
});

test("Run all checks runs the full suite and shows each result and the commit", async () => {
  await pane().getByRole("button", { name: "Run all checks" }).click();
  await checks().getByText("2 tests failed").waitFor();
  await checks().getByText(/^At commit [0-9a-f]{7}$/).waitFor();
});

test("an edit after the run makes the checks out of date", async () => {
  const worktrees = join(wizard.repo, ".factory/worktrees");
  const [tree] = readdirSync(worktrees);
  writeFileSync(join(worktrees, tree, "README.md"), "# Changed\n");
  await pane().getByRole("button", { name: "Refresh", exact: true }).click();
  await checks().getByText(/^Out of date, ran at [0-9a-f]{7}$/).waitFor();
});
