// Feature test for the Wizard's own agent sign-ins: a fake agent with home_env keeps its login in a folder the Wizard gives it under its
// app data. A login elsewhere doesn't count; a login in the Wizard's folder does, after Check again.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Wizard } from "./cdp.ts";

const fake = resolve("test/feature/fake-agent.mjs");
let repo: string;
let home: string;
let wizard: Wizard;

function find(dir: string, name: string): string | undefined {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const path = join(dir, entry.name);
    if (entry.name === name) return path;
    const found = find(path, name);
    if (found) return found;
  }
  return undefined;
}

before(async () => {
  repo = mkdtempSync(join(tmpdir(), "wizard-repo-"));
  home = mkdtempSync(join(tmpdir(), "wizard-home-"));
  cpSync("factory", join(repo, "factory"), { recursive: true });
  const shared = join(home, "shared-login");
  mkdirSync(shared);
  writeFileSync(join(shared, "login.json"), "{}");
  const agent = `{ command: node, args: [${JSON.stringify(fake)}], home_env: FAKE_HOME, env: { FAKE_HOME: ${JSON.stringify(shared)} } }`;
  writeFileSync(join(repo, "factory/wizard.yaml"), `agent: claude\nagents:\n  claude: ${agent}\nevent_log: off\n`);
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

test("the Wizard's agent ignores a login made elsewhere and uses one in the Wizard's own folder", async () => {
  assert.ok(await wizard.click("Agents"));
  await wizard.waitFor(/Not signed in/);
  const own = find(home, "agent-homes");
  assert.ok(own, "the Wizard made an agent-homes folder in its app data");
  writeFileSync(join(own!, "claude", "login.json"), "{}");
  const agentsCheck = `[...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Check again").at(-1)?.click() === undefined`;
  assert.ok(await wizard.eval<boolean>(agentsCheck));
  await wizard.waitFor(/Signed in as test@example.com/);
});
