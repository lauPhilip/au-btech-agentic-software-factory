// Feature test for thread states: the real Wizard runs a thread on a fake agent in a repo without npm ci. The checks cannot run, so the
// thread is blocked (only the lead starts threads, so the test starts one through the bridge), and the thread list and the thread itself must say why in one plain line, with the raw output behind "Show details".
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Wizard } from "./cdp.ts";

const fake = resolve("test/feature/fake-agent.mjs");
let repo: string;
let home: string;
let wizard: Wizard;

before(async () => {
  repo = mkdtempSync(join(tmpdir(), "wizard-repo-"));
  home = mkdtempSync(join(tmpdir(), "wizard-home-"));
  cpSync("factory", join(repo, "factory"), { recursive: true });
  writeFileSync(join(repo, "factory/wizard.yaml"), `agent: claude\nagents:\n  claude: { command: node, args: [${JSON.stringify(fake)}] }\nevent_log: off\n`);
  writeFileSync(join(repo, "package.json"), '{ "name": "demo", "private": true }\n');
  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "init", "--allow-empty"], { cwd: repo });
  wizard = await Wizard.open(repo, { XDG_CONFIG_HOME: home, HOME: home });
  await wizard.waitFor(/factory/);
});

after(() => {
  wizard?.close();
  rmSync(repo, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test("a blocked thread says why in the list and at the top of the thread", async () => {
  await wizard.startThread("Fix the date format");
  const list = await wizard.waitFor(/blocked[\s\S]*Checks could not run: the repo needs npm ci once\./);
  assert.match(list, /Fix the date format/);
  await wizard.eval(`document.querySelector('wizard-threads ul.list button').click()`);
  await wizard.waitFor(/Blocked: Checks could not run: the repo needs npm ci once\./);
  assert.ok(await wizard.click("Diff and checks"));
  const details = await wizard.eval<boolean>(`!!document.querySelector('.review__checks details:not([open]) summary')`);
  assert.ok(details);
});
