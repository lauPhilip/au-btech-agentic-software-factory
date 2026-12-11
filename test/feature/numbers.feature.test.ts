// Feature test for the Numbers tab: the real Wizard opens a repo whose event log has one thread with tokens and a failed check. The
// tab shows the measures from that log and git, cost per zone, and the measures that need GitHub. The Project tab's readiness box
// names what blocks agents in that repo: it has no tests check.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
  cpSync("rules", join(repo, "rules"), { recursive: true });
  writeFileSync(join(repo, "factory/wizard.yaml"), `agent: claude\nagents:\n  claude: { command: node, args: [${JSON.stringify(fake)}] }\nevent_log: off\n`);
  mkdirSync(join(repo, ".factory/wizard"), { recursive: true });
  const line = (type: string, data: unknown, zone?: string) => JSON.stringify({ schema: 1, at: "2030-01-01T00:00:00Z", session: "t1", type, actor: "wizard", ...(zone ? { zone } : {}), data });
  writeFileSync(join(repo, ".factory/wizard/t1.jsonl"), [line("session.started", {}), line("permission.auto", {}, "docs"), line("agent.usage", { seconds: 240, tokens: { total: 9000 } }), line("checks", { ok: false })].join("\n"));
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

test("the Numbers tab shows the factory measures from the local log and git", async () => {
  assert.ok(await wizard.click("Numbers"));
  const page = await wizard.waitFor(/From 1 threads in this repo's local event log/);
  assert.match(page, /Check failure rate\s+100%/);
  assert.match(page, /Tokens per thread\s+9000/);
  assert.match(page, /Rules turned into checks\s+\d+%/);
  assert.match(page, /Lead time\s+needs GitHub/);
  assert.match(page, /docs\s+1\s+9000\s+4 min/);
});

test("the Project tab's readiness box says what blocks agents", async () => {
  assert.ok(await wizard.click("Project"));
  assert.ok(await wizard.click("Check readiness"));
  const page = await wizard.waitFor(/thing\(s\) block agents\./);
  assert.match(page, /✗ tests: no tests check, so agents cannot show a change works/);
  assert.match(page, /Fix: add a check with run: and tests: under checks in factory\/wizard\.yaml/);
  assert.match(page, /✓ zones: agents may work in/);
});
