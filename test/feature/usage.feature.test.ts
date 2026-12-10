// Feature test for cost per thread: the real Wizard runs a thread on a fake agent that reports tokens and a cost. The thread header
// shows the total, and the thread's log has an agent.usage event with the run time and tokens.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  writeFileSync(join(repo, "factory/wizard.yaml"), `agent: claude\nagents:\n  claude: { command: node, args: [${JSON.stringify(fake)}], env: { FAKE_USAGE: "yes" } }\nevent_log: local\n`);
  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "init", "--allow-empty"], { cwd: repo });
  wizard = await Wizard.open(repo, { XDG_CONFIG_HOME: home, HOME: home });
  await wizard.waitFor(/No threads yet/);
});

after(() => {
  wizard?.close();
  rmSync(repo, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

test("the thread header shows tokens, time and cost, and the log has agent.usage", async () => {
  await wizard.eval(`wizard.send({ type: "session.start", data: { prompt: "Count the cost" } })`);
  await wizard.waitFor(/Count the cost\s+(working|idle|blocked)/);
  await wizard.eval(`document.querySelector('wizard-threads ul.list button').click()`);
  await wizard.waitFor(/Count the cost · claude · \w+[^\n]*· 2k tokens, \d+ s, 0\.25 USD/);
  const usage = readdirSync(join(repo, ".factory/wizard"))
    .filter((f) => f.endsWith(".jsonl"))
    .flatMap((f) => readFileSync(join(repo, ".factory/wizard", f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)))
    .find((e) => e.type === "agent.usage");
  assert.deepEqual(usage?.data.tokens, { input: 1000, output: 500, cached: 0, total: 1500 });
});
