// Feature tests for the Wizard's check runner: after a thread's turn the checks from wizard.yaml run in its worktree, the Diff and checks
// tab shows each result and the commit they ran on, and an edit after the run makes them show as out of date. After a turn only related
// tests run, stage pr checks wait, and checks that already failed before any change go to a person instead of the agent, and the bomb box says the thread stopped once you leave it; "Run all checks" runs the full suite and saves it as CTRF. Runs the real app with the fake agent.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openWizard, pickProject, wizardYaml, type Wizard } from "./wizard.ts";

const node = (code: string) => JSON.stringify(`"${process.execPath}" -e "${code}"`);
const CHECKS = [
  "checks:",
  `  - { name: lint, run: ${node("console.log('lint ok')")} }`,
  `  - { name: tests, run: ${node("console.log('2 tests failed'); process.exit(1)")}, related: ${node("")} }`,
  `  - { name: style, run: ${node("console.log('style off'); process.exit(1)")} }`,
  `  - { name: scan, run: ${node("console.log('scan ok')")}, stage: pr }`,
  "",
].join("\n");
let wizard: Wizard;

before(async () => {
  wizard = await openWizard({ approval: "auto", files: { "factory/wizard.yaml": wizardYaml() + CHECKS } });
  await pickProject(wizard.page);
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
  await pane().getByText("Done: check my work").first().waitFor();
  await pane().getByRole("tab", { name: "Diff and checks" }).click();
  await checks().getByText("✓ lint").waitFor();
  await checks().getByText("no tests import the changed files").waitFor();
  await checks().getByText("runs before a pull request only").waitFor();
  await checks().getByText(/^At commit [0-9a-f]{7}, related tests only$/).waitFor();
});

test("checks that already fail before any change go to a person, not back to the agent", async () => {
  const log = join(wizard.repo, ".factory/wizard");
  const stops = () => readdirSync(log).flatMap((f) => readFileSync(join(log, f), "utf8").split("\n").filter((l) => l.includes('"repair.stop"')));
  for (let i = 0; i < 40 && stops().length === 0; i++) await new Promise((r) => setTimeout(r, 250));
  const gap = "style already fails before any change. Fix it in the repo, or remove it from checks in factory/wizard.yaml.";
  assert.ok((stops()[0] ?? "").includes(`"reason":"person","gap":"${gap}"`), stops()[0]);
  await pane().getByRole("tab", { name: "Agent" }).click();
  assert.equal(await pane().getByText(/try 1 of 3/).count(), 0);
  await wizard.page.getByRole("status").getByText(`Needs a person: ${gap}`).waitFor();
  const bomb = wizard.page.getByRole("alert", { name: "Thread stopped" });
  assert.equal(await bomb.count(), 0);
  const taskbar = wizard.page.getByRole("navigation", { name: "Taskbar" });
  await taskbar.getByRole("button", { name: "Desktop" }).click();
  await bomb.getByText(`Needs a person: ${gap}`).waitFor();
  await bomb.getByRole("button", { name: "OK" }).click();
  await bomb.waitFor({ state: "detached" });
  await taskbar.getByRole("button", { name: "Workbench" }).click();
  await pane().getByRole("tab", { name: "Diff and checks" }).click();
  const reports = wizard.page.locator("wizard-lead").getByText(/Thread "check my work" is now/);
  assert.equal(await reports.count(), 1, "one report line per thread in the lead chat");
});

test("Run all checks runs the full suite and shows each result and the commit", async () => {
  await pane().getByRole("button", { name: "Run all checks" }).click();
  await checks().getByText("2 tests failed").waitFor();
  await checks().getByText(/^At commit [0-9a-f]{7}$/).waitFor();
  const results = join(wizard.repo, ".factory/results");
  const full = readdirSync(results).find((f) => f.endsWith("-full.json"))!;
  const report = JSON.parse(readFileSync(join(results, full), "utf8"));
  assert.equal(report.reportFormat, "CTRF");
  assert.deepEqual(report.results.tests.map((t: { name: string; status: string }) => `${t.name} ${t.status}`), ["lint passed", "tests failed", "style failed", "scan passed"]);
});

test("an edit after the run makes the checks out of date", async () => {
  const worktrees = join(wizard.repo, ".factory/worktrees");
  const [tree] = readdirSync(worktrees);
  writeFileSync(join(worktrees, tree, "README.md"), "# Changed\n");
  await pane().getByRole("button", { name: "Refresh", exact: true }).click();
  await checks().getByText(/^Out of date, ran at [0-9a-f]{7}$/).waitFor();
});
