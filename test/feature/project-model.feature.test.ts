// Feature test for a project that fixes its model: the real Wizard runs a project with `model: test-model` on a fake agent that takes a
// model. The Project view shows the fixed model, and the lead's agent is started with it.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
  const agent = `{ command: node, args: [${JSON.stringify(fake)}], model_env: ANTHROPIC_MODEL, env: { ANTHROPIC_MODEL: default-model } }`;
  writeFileSync(join(repo, "factory/wizard.yaml"), `agent: claude\nagents:\n  claude: ${agent}\nevent_log: off\n`);
  appendFileSync(join(repo, "factory/projects/factory/project.yaml"), "agent: claude\nmodel: test-model\n");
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

test("the Project view shows the fixed model and the lead's agent runs on it", async () => {
  assert.ok(await wizard.click("Project"));
  await wizard.waitFor(/Model: test-model, fixed by this project/);
  assert.ok(await wizard.click("Start lead for factory"));
  await wizard.waitFor(/Lead · /);
  const ready = `[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Send" && !b.disabled)`;
  for (let i = 0; i < 80 && !(await wizard.eval<boolean>(ready)); i++) await new Promise((r) => setTimeout(r, 250));
  await wizard.eval(`(() => { const t = document.querySelector('textarea[aria-label="Message the lead"]'); t.value = "which model"; t.dispatchEvent(new Event("input")); })()`);
  assert.ok(await wizard.click("Send"));
  const text = await wizard.waitFor(/Done: which model \(model test-model\)/);
  assert.doesNotMatch(text, /default-model/);
});
