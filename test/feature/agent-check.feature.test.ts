// Feature test for checking agents: the real Wizard runs with one fake agent that answers and one that never does. The Project tab's Agent
// dropdown must show the working agent as signed in while the stuck one is still checking, then mark only the stuck one, which says why when picked.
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
  const agent = (hang: string) => `{ command: node, args: [${JSON.stringify(fake)}], env: { FAKE_HANG: "${hang}" } }`;
  writeFileSync(join(repo, "factory/wizard.yaml"), `agent: claude\nagents:\n  claude: ${agent("no")}\n  stuck: ${agent("yes")}\nevent_log: off\nagent_check_seconds: 10\n`);
  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "init", "--allow-empty"], { cwd: repo });
  wizard = await Wizard.open(repo, { XDG_CONFIG_HOME: home, HOME: home });
  await wizard.waitFor(/factory/);
});

after(() => {
  wizard?.close();
  rmSync(repo, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

test("a stuck agent does not block the Agent dropdown, and it says why when picked", async () => {
  assert.ok(await wizard.click("Project"));
  const options = `[...document.querySelectorAll('select[aria-label="Agent for this project"] option')].map((o) => o.textContent.trim())`;
  for (let i = 0; i < 40 && !(await wizard.eval<string[]>(options)).includes("claude (default) · signed in"); i++) await new Promise((r) => setTimeout(r, 250));
  assert.deepEqual(await wizard.eval<string[]>(options), ["claude (default) · signed in", "stuck · checking"]);
  for (let i = 0; i < 100 && (await wizard.eval<string[]>(options)).includes("stuck · checking"); i++) await new Promise((r) => setTimeout(r, 250));
  assert.deepEqual(await wizard.eval<string[]>(options), ["claude (default) · signed in", "stuck · can't start"]);
  assert.ok(await wizard.choose('select[aria-label="Agent for this project"]', "stuck"));
  await wizard.waitFor(/Could not start: no answer in 10 seconds/);
});
