// Feature test for signing out after idle time: the Wizard runs with a short sign_out_after_minutes and a fake agent signed in through
// the Wizard's own login folder. With no input, it warns, signs out, deletes that login and shows the agent as not signed in.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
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
  const agent = `{ command: node, args: [${JSON.stringify(fake)}], home_env: FAKE_HOME }`;
  const settings = "event_log: off\nsign_out_after_minutes: 0.25\nsign_out_on_lock: false\n";
  writeFileSync(join(repo, "factory/wizard.yaml"), `agent: claude\nagents:\n  claude: ${agent}\n${settings}`);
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

test("with nobody at the computer, the Wizard warns, signs out and deletes its agent login", async () => {
  assert.ok(await wizard.click("Agents"));
  await wizard.waitFor(/Not signed in/);
  const login = join(find(home, "agent-homes")!, "claude", "login.json");
  writeFileSync(login, "{}");
  const agentsCheck = `[...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Check again").at(-1)?.click() === undefined`;
  assert.ok(await wizard.eval<boolean>(agentsCheck));
  await wizard.waitFor(/Signed in as test@example.com/);
  const after = await wizard.waitFor(/Signed out of your agents after 0.25 min of no use/, 30_000);
  assert.ok(!existsSync(login));
  assert.match(await wizard.waitFor(/Not signed in/), /Sign in again in the Agents tab/);
  assert.doesNotMatch(after, /Signed in as/);
});
