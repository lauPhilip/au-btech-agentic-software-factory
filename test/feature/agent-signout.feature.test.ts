// Feature test for signing out after idle time: the Wizard runs with a short sign_out_after_minutes and a fake agent signed in through
// the Wizard's own login folder, wrapped so its last answer takes 25 seconds. The idle limit is 15 s (0.25 min): long enough for a slow start on a
// busy Windows runner, short enough that the test takes under a minute, not two. While the lead works the Wizard never signs out; once the lead
// is done and nobody uses the computer, it signs out, deletes that login and shows the agent as not signed in.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { remove, Wizard } from "./cdp.ts";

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
  const slow = join(home, "slow-agent.mjs");
  writeFileSync(
    slow,
    `import { spawn } from "node:child_process";
const child = spawn(process.execPath, [${JSON.stringify(fake)}], { stdio: ["pipe", "pipe", "inherit"] });
process.stdin.pipe(child.stdin);
let late = false;
child.stdout.on("data", (d) => { late ||= String(d).includes("Done:"); setTimeout(() => process.stdout.write(d), late ? 25000 : 0); });
`,
  );
  const agent = `{ command: node, args: [${JSON.stringify(slow)}], home_env: FAKE_HOME }`;
  const settings = "event_log: off\nsign_out_after_minutes: 0.25\nsign_out_on_lock: false\n";
  writeFileSync(join(repo, "factory/wizard.yaml"), `agent: claude\nagents:\n  claude: ${agent}\n${settings}`);
  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "init", "--allow-empty"], { cwd: repo });
  wizard = await Wizard.open(repo, { XDG_CONFIG_HOME: home, HOME: home });
  await wizard.waitFor(/factory/);
});

after(() => {
  wizard?.close();
  remove(repo, home);
});

test("the Wizard never signs out while the lead works, and signs out and deletes its agent login once nobody is using it", async () => {
  assert.ok(await wizard.openPage("Project"));
  await wizard.waitFor(/Not signed in\./);
  const login = join(find(home, "agent-homes")!, "claude", "login.json");
  writeFileSync(login, "{}");
  assert.ok(
    await wizard.eval<boolean>(
      `(() => { const b = [...document.querySelectorAll(".agent button")].find((x) => x.textContent.trim() === "Check again"); b?.click(); return !!b; })()`,
    ),
  );
  await wizard.waitFor(/Signed in as test@example.com/);

  assert.ok(await wizard.openPage("Workbench"));
  const opened = Date.now();
  assert.ok(await wizard.click("Start lead for factory"));
  await wizard.waitFor(/Lead · /);
  const ready = `[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Send" && !b.disabled)`;
  for (let i = 0; i < 80 && !(await wizard.eval<boolean>(ready)); i++) await new Promise((r) => setTimeout(r, 250));
  await wizard.eval(
    `(() => { const t = document.querySelector('textarea[aria-label="Message the lead"]'); t.value = "take your time"; t.dispatchEvent(new Event("input")); })()`,
  );
  assert.ok(await wizard.click("Send"));
  await new Promise((r) => setTimeout(r, Math.max(0, opened + 20_000 - Date.now())));
  assert.doesNotMatch(await wizard.text(), /Signed out/);
  assert.ok(existsSync(login));

  await wizard.waitFor(/Done: take your time/, 60_000);
  await wizard.waitFor(/Signed out of your agents after 0.25 min of no use/, 60_000);
  assert.ok(!existsSync(login));
  assert.ok(await wizard.openPage("Project"));
  assert.match(await wizard.waitFor(/Not signed in/), /Sign in again on the Settings page/);
});
