// Feature test for checking agents: the real Wizard runs with one fake agent that answers and one that never does. The Agents tab must
// show the working agent as signed in while the stuck one is still checking, then show an error on the stuck agent's row only.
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
  writeFileSync(join(repo, "factory/wizard.yaml"), `agent: claude\nagents:\n  claude: ${agent("no")}\n  stuck: ${agent("yes")}\nevent_log: off\nagent_check_seconds: 4\n`);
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

test("a stuck agent does not block the Agents tab, and its row says why", async () => {
  assert.ok(await wizard.click("Agents"));
  const early = await wizard.waitFor(/Signed in as test@example.com/, 3_000);
  assert.match(early, /Checking…/);
  const late = await wizard.waitFor(/Could not start: no answer in 4 seconds/, 15_000);
  assert.match(late, /Signed in as test@example.com/);
  for (let i = 0; i < 60 && /Checking/.test(await wizard.text()); i++) await new Promise((r) => setTimeout(r, 250));
  assert.doesNotMatch(await wizard.text(), /Checking/);
});
