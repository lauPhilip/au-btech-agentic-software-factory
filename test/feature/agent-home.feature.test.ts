// Feature test for the Wizard's own agent sign-ins: a fake agent with home_env keeps its login in a folder the Wizard gives it under its
// app data. A login elsewhere doesn't count; a login in the Wizard's folder does, after Check again. A pinned npx agent already installed in
// the Wizard's agent-packages folder starts with node, without npx: its package does not exist on npm, so only that start can answer.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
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
  const packed = join(home, "data", "agent-packages", "fake-acp_1.0.0", "node_modules", "fake-acp");
  mkdirSync(packed, { recursive: true });
  writeFileSync(join(packed, "package.json"), JSON.stringify({ name: "fake-acp", version: "1.0.0", bin: { "fake-acp": "index.mjs" } }));
  writeFileSync(join(packed, "index.mjs"), `import ${JSON.stringify(pathToFileURL(fake).href)};\n`);
  const npx = `{ command: npx, args: ["-y", "fake-acp@1.0.0"], env: { FAKE_SIGNED_IN: "yes" } }`;
  writeFileSync(join(repo, "factory/wizard.yaml"), `agent: claude\nagents:\n  claude: ${agent}\n  packed: ${npx}\nevent_log: off\n`);
  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "init", "--allow-empty"], { cwd: repo });
  wizard = await Wizard.open(repo, { XDG_CONFIG_HOME: home, HOME: home, FACTORY_WIZARD_DATA: join(home, "data") });
  await wizard.waitFor(/factory/);
});

after(() => {
  wizard?.close();
  rmSync(repo, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

test("the Wizard's agent ignores a login made elsewhere and uses one in the Wizard's own folder", async () => {
  assert.ok(await wizard.click("Project"));
  await wizard.waitFor(/Not signed in\./);
  const own = find(home, "agent-homes");
  assert.ok(own, "the Wizard made an agent-homes folder in its app data");
  writeFileSync(join(own!, "claude", "login.json"), "{}");
  assert.ok(await wizard.eval<boolean>(`(() => { const b = [...document.querySelectorAll(".agent button")].find((x) => x.textContent.trim() === "Check again"); b?.click(); return !!b; })()`));
  await wizard.waitFor(/Signed in as test@example.com/);
});

test("a pinned npx agent installed in the Wizard's folder starts with node, without npx", async () => {
  await wizard.waitFor(/packed[\s\S]{0,200}Signed in as test@example\.com/);
});
