// Feature test for thread capacity: the real Wizard runs with max_threads 1 and a fake agent. A second thread waits as queued while
// the first is open, and starts and answers once the first is marked done. The thread's log shows how long it waited.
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
  writeFileSync(join(repo, "factory/wizard.yaml"), `agent: claude\nagents:\n  claude: { command: node, args: [${JSON.stringify(fake)}] }\nevent_log: local\nmax_threads: 1\n`);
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

const startThread = async (prompt: string) => {
  await wizard.eval(`(() => { const t = document.querySelector('input[aria-label="New thread"]'); t.value = ${JSON.stringify(prompt)}; t.dispatchEvent(new Event("input")); })()`);
  assert.ok(await wizard.click("Start"));
};

const pick = (title: string) => wizard.eval(`[...document.querySelectorAll('wizard-threads ul.list button')].find((b) => b.textContent.includes(${JSON.stringify(title)}))?.click() === undefined`);

test("a thread past max_threads waits as queued and starts when the open thread is done", async () => {
  await startThread("First task");
  await wizard.waitFor(/First task\s+(working|idle|blocked)/);
  await pick("First task");
  await wizard.waitFor(/Done: First task/);
  await startThread("Second task");
  await wizard.waitFor(/Second task\s+queued/);
  assert.ok(await wizard.click("Done"));
  await wizard.waitFor(/Second task\s+(working|idle|blocked)/);
  await pick("Second task");
  await wizard.waitFor(/Done: Second task/);
  const lines = readdirSync(join(repo, ".factory/wizard"))
    .filter((f) => f.endsWith(".jsonl"))
    .flatMap((f) => readFileSync(join(repo, ".factory/wizard", f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)));
  assert.ok(lines.some((e) => e.type === "thread.queued"));
  assert.equal(typeof lines.find((e) => e.type === "thread.dequeued")?.data.seconds, "number");
});
