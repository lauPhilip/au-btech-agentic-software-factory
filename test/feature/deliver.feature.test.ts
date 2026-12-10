// Feature test for the Deliver tab: the real Wizard runs on a repo with the template's factory/delivery.yaml, whose commands only echo.
// A person deploys main; then a smoke check that fails brings up a card, and "Roll back now" puts back the last good commit.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Wizard } from "./cdp.ts";

const fake = resolve("test/feature/fake-agent.mjs");
let repo: string;
let home: string;
let wizard: Wizard;

const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], { cwd: repo, encoding: "utf8" }).trim();
const press = (prefix: string) => wizard.eval<boolean>(`(() => { const b = [...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(${JSON.stringify(prefix)}) && !b.disabled); b?.click(); return !!b; })()`);

before(async () => {
  repo = mkdtempSync(join(tmpdir(), "wizard-repo-"));
  home = mkdtempSync(join(tmpdir(), "wizard-home-"));
  cpSync("factory", join(repo, "factory"), { recursive: true });
  writeFileSync(join(repo, "factory/wizard.yaml"), `agent: claude\nagents:\n  claude: { command: node, args: [${JSON.stringify(fake)}] }\nevent_log: off\n`);
  writeFileSync(join(repo, ".gitignore"), ".factory/\n");
  git("init", "-q", "-b", "main");
  git("add", ".");
  git("commit", "-qm", "init");
  wizard = await Wizard.open(repo, { XDG_CONFIG_HOME: home, HOME: home });
  await wizard.waitFor(/factory/);
});

after(() => {
  wizard?.close();
  rmSync(repo, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

test("a person deploys from the Deliver tab, and a failed smoke check asks before it rolls back", async () => {
  const first = git("rev-parse", "HEAD");
  assert.ok(await wizard.click("Deliver"));
  await wizard.waitFor(/staging\s+nothing yet\s+[0-9a-f]{7}/);
  assert.ok(await press("Deploy"));
  await wizard.waitFor(new RegExp(`✓ staging at ${first.slice(0, 7)}[\\s\\S]*✓ smoke: echo smoke check staging`));

  const path = join(repo, "factory/delivery.yaml");
  writeFileSync(path, readFileSync(path, "utf8").replace("smoke: echo smoke check {env}", "smoke: exit 3"));
  git("commit", "-qam", "break smoke");
  assert.ok(await wizard.click("Deliver"));
  await wizard.waitFor(new RegExp(`staging\\s+${first.slice(0, 7)}\\s+${git("rev-parse", "--short=7", "HEAD")}`));
  assert.ok(await press("Deploy"));
  await wizard.waitFor(new RegExp(`Smoke check failed on staging\\. Roll back to ${first.slice(0, 7)}\\?`));
  assert.ok(await wizard.click("Roll back now"));
  const done = await wizard.waitFor(/✗ staging at[\s\S]*rolled back to/);
  assert.match(done, new RegExp(`✓ rollback: echo roll back staging to ${first}`));
});
