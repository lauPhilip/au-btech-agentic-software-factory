// Feature test for the Classify station: the real Wizard runs the lead on a fake agent, with a fake `gh` first on PATH. "Classify new
// issues" sends the lead the station prompt; then the lead calls its Wizard tools to list and classify issues. The fake gh gets only
// allowed labels and the comment, and the Wizard log has issue.classified. Linux and macOS only (sh script).
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { Wizard } from "./cdp.ts";

const fake = resolve("test/feature/fake-agent.mjs");
let repo: string;
let home: string;
let wizard: Wizard;

const ISSUES = [{ number: 7, title: "Export breaks on Safari", body: "Steps: ...", labels: [] }, { number: 8, title: "Old", body: "", labels: [{ name: "factory" }] }];
const LIST = `(() => { const t = document.querySelector('textarea[aria-label="Message the lead"]'); t.value = 'call tool: list_new_issues {}'; t.dispatchEvent(new Event("input")); })()`;
const NEEDS_INFO = `(() => { const t = document.querySelector('textarea[aria-label="Message the lead"]'); t.value = 'call tool: classify_issue {"issue":7,"verdict":"needs-info","labels":["bug"],"zones":["wizard"],"reason":"Which Safari version?"}'; t.dispatchEvent(new Event("input")); })()`;
const UNKNOWN = `(() => { const t = document.querySelector('textarea[aria-label="Message the lead"]'); t.value = 'call tool: classify_issue {"issue":7,"verdict":"ready","labels":["urgent"],"reason":"x"}'; t.dispatchEvent(new Event("input")); })()`;

before(async () => {
  repo = mkdtempSync(join(tmpdir(), "wizard-repo-"));
  home = mkdtempSync(join(tmpdir(), "wizard-home-"));
  cpSync("factory", join(repo, "factory"), { recursive: true });
  const bin = join(home, "bin");
  mkdirSync(bin);
  writeFileSync(join(home, "issues.json"), JSON.stringify(ISSUES));
  const gh = `#!/bin/sh\necho "$*" >> "${join(home, "gh.log")}"\ncase "$1 $2" in\n  "issue list") cat "${join(home, "issues.json")}" ;;\n  "auth status") echo "Logged in to github.com account tester" ;;\nesac\nexit 0\n`;
  writeFileSync(join(bin, "gh"), gh);
  chmodSync(join(bin, "gh"), 0o755);
  writeFileSync(join(repo, "factory/wizard.yaml"), `agent: claude\nagents:\n  claude: { command: node, args: [${JSON.stringify(fake)}] }\nevent_log: local\n`);
  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "init", "--allow-empty"], { cwd: repo });
  wizard = await Wizard.open(repo, { XDG_CONFIG_HOME: home, HOME: home, PATH: `${bin}${delimiter}${process.env.PATH}` });
  await wizard.waitFor(/factory/);
});

after(async () => {
  wizard?.close();
  await new Promise((r) => setTimeout(r, 1000));
  rmSync(repo, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const READY = `[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Classify new issues" && !b.disabled)`;

async function untilReady(): Promise<void> {
  for (let i = 0; i < 120 && !(await wizard.eval<boolean>(READY)); i++) await new Promise((r) => setTimeout(r, 250));
}

async function tell(typeIt: string): Promise<void> {
  await untilReady();
  await wizard.eval(typeIt);
  assert.ok(await wizard.click("Send"));
}

test("Classify new issues asks the lead, and the lead's tools label issues through gh", { skip: process.platform === "win32" }, async () => {
  assert.ok(await wizard.click("Start lead for factory"));
  await untilReady();
  assert.ok(await wizard.click("Classify new issues"));
  await wizard.waitFor(/Done: Then tell me what you classified, in a short list\./);
  await tell(LIST);
  const listed = await wizard.waitFor(/Tool: \{"issues"[^\n]*/);
  assert.match(listed, /"number":7/);
  assert.doesNotMatch(listed, /"number":8/);
  await tell(NEEDS_INFO);
  await wizard.waitFor(/Tool: issue #7: needs-info, labels bug, needs-info/);
  await tell(UNKNOWN);
  await wizard.waitFor(/not in factory\/wizard\.yaml classify\.labels: urgent/);
  const gh = readFileSync(join(home, "gh.log"), "utf8");
  assert.match(gh, /issue edit 7 --add-label bug,needs-info/);
  assert.match(gh, /issue comment 7 --body Needs more info: Which Safari version\?/);
  assert.doesNotMatch(gh, /urgent/);
  assert.match(readFileSync(join(repo, ".factory/wizard/classify.jsonl"), "utf8"), /"type":"issue.classified"/);
});
