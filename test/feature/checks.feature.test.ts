// Feature tests for the Wizard's check runner: after a thread's turn the checks from wizard.yaml run in its worktree, the Diff and checks
// tab shows each result and the commit they ran on, and an edit after the run makes them show as out of date. Runs the real app with the fake agent.
import { after, before, test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Wizard } from "./cdp.ts";

const fake = resolve("test/feature/fake-agent.mjs");
const node = (code: string) => JSON.stringify(`"${process.execPath}" -e "${code}"`);
const CHECKS = ["checks:", `  - { name: lint, run: ${node("console.log('lint ok')")} }`, `  - { name: tests, run: ${node("console.log('2 tests failed'); process.exit(1)")} }`].join("\n");
let repo: string;
let home: string;
let wizard: Wizard;

const startThread = (prompt: string) =>
  wizard.eval(`(() => { const i = document.querySelector('input[aria-label="New thread"]'); i.value = ${JSON.stringify(prompt)}; i.dispatchEvent(new Event("input")); })()`);
const openThread = (title: string) =>
  wizard.eval<boolean>(`(() => { const b = [...document.querySelectorAll('[aria-label="Threads"] button')].find((b) => b.textContent.includes(${JSON.stringify(title)})); b?.click(); return !!b; })()`);

before(async () => {
  repo = mkdtempSync(join(tmpdir(), "wizard-repo-"));
  home = mkdtempSync(join(tmpdir(), "wizard-home-"));
  mkdirSync(join(repo, "factory"));
  writeFileSync(join(repo, "README.md"), "# Demo\n");
  writeFileSync(join(repo, "factory/wizard.yaml"), `agent: claude\nagents:\n  claude: { command: node, args: [${JSON.stringify(fake)}] }\nevent_log: local\n${CHECKS}\n`);
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=test", "-c", "user.email=test@example.com", ...args]);
  git("init", "-q");
  git("add", ".");
  git("commit", "-qm", "init");
  wizard = await Wizard.open(repo, { XDG_CONFIG_HOME: home, HOME: home });
  await wizard.waitFor(/No threads yet/);
});

after(() => {
  wizard?.close();
  rmSync(repo, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

test("checks run after a turn and show their results and commit", async () => {
  await startThread("check my work");
  await wizard.click("Start");
  await wizard.waitFor(/check my work/);
  await openThread("check my work");
  await wizard.waitFor(/Done: check my work/);
  await wizard.click("Diff and checks");
  await wizard.waitFor(/✓ lint/);
  await wizard.waitFor(/✗ tests\s+2 tests failed/);
  await wizard.waitFor(/At commit [0-9a-f]{7}/);
});

test("an edit after the run makes the checks out of date", async () => {
  const worktrees = join(repo, ".factory/worktrees");
  const [tree] = readdirSync(worktrees);
  writeFileSync(join(worktrees, tree, "README.md"), "# Changed\n");
  await wizard.click("Refresh");
  await wizard.waitFor(/Out of date, ran at [0-9a-f]{7}/);
});
