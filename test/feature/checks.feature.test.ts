// Feature tests for the Wizard's check runner: after a thread's turn the checks from wizard.yaml run in its worktree, the Diff and checks
// tab shows each result and the commit they ran on, and an edit after the run makes them show as out of date. After a turn only related
// tests run; "Run all checks" runs the full suite. Runs the real app with the fake agent.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Wizard } from "./cdp.ts";

const fake = resolve("test/feature/fake-agent.mjs");
const node = (code: string) => JSON.stringify(`"${process.execPath}" -e "${code}"`);
const CHECKS = ["checks:", `  - { name: lint, run: ${node("console.log('lint ok')")} }`, `  - { name: tests, run: ${node("console.log('2 tests failed'); process.exit(1)")}, related: ${node("")} }`].join("\n");
let repo: string;
let home: string;
let wizard: Wizard;

const openThread = () => wizard.eval(`document.querySelector('wizard-threads ul.list button').click()`);

before(async () => {
  repo = mkdtempSync(join(tmpdir(), "wizard-repo-"));
  home = mkdtempSync(join(tmpdir(), "wizard-home-"));
  cpSync("factory", join(repo, "factory"), { recursive: true });
  writeFileSync(join(repo, "README.md"), "# Demo\n");
  writeFileSync(join(repo, "factory/wizard.yaml"), `agent: claude\nagents:\n  claude: { command: node, args: [${JSON.stringify(fake)}] }\nevent_log: local\n${CHECKS}\n`);
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=test", "-c", "user.email=test@example.com", ...args]);
  git("init", "-q");
  git("add", ".");
  git("commit", "-qm", "init");
  wizard = await Wizard.open(repo, { XDG_CONFIG_HOME: home, HOME: home });
  await wizard.waitFor(/Start lead for factory/);
});

after(() => {
  wizard?.close();
  rmSync(repo, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

test("after a turn only related tests run, and the tab says so", async () => {
  await wizard.startThread("check my work");
  await openThread();
  await wizard.waitFor(/Done: check my work/);
  await wizard.click("Diff and checks");
  await wizard.waitFor(/✓ lint/);
  await wizard.waitFor(/✓ tests\s+no tests import the changed files/);
  await wizard.waitFor(/At commit [0-9a-f]{7}, related tests only/);
});

test("Run all checks runs the full suite and shows each result and the commit", async () => {
  assert.ok(await wizard.click("Run all checks"));
  await wizard.waitFor(/✗ tests\s+2 tests failed/);
  const text = await wizard.waitFor(/At commit [0-9a-f]{7}/);
  assert.doesNotMatch(text, /related tests only/);
});

test("an edit after the run makes the checks out of date", async () => {
  const worktrees = join(repo, ".factory/worktrees");
  const [tree] = readdirSync(worktrees);
  writeFileSync(join(worktrees, tree, "README.md"), "# Changed\n");
  assert.ok(await wizard.click("Refresh"));
  await wizard.waitFor(/Out of date, ran at [0-9a-f]{7}/);
});
