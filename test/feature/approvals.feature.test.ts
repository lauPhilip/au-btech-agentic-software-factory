// Feature test for approval cards: the real Wizard runs a thread on a fake agent that asks to run a command and offers "Always allow".
// The card must not offer it, and the agent must get a one-time answer, so the zone gate keeps deciding every later call.
// The card says in plain words what the agent wants to do and why it needs a person, and the header and the Desktop's Today window show it waits for you; Open it goes back to the thread. The open thread gets the widest column, and Ctrl = zooms.
// A read of .env is refused with no card, for the lead and for the thread. A connector write tool asks with its own plain reason.
// Only the lead starts threads: the UI has no New thread bar, the bridge has no way to start one, and the lead's thread waits for a Start card,
// which a screen reader hears from one status line, since transcripts are not live regions.
// The command is on the sensitive list, so it asks even in the auto tooling zone. The lead gate refuses the lead's own command with its rule, and Decline on a Start card starts nothing.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
  writeFileSync(
    join(repo, "factory/wizard.yaml"),
    `agent: claude\nagents:\n  claude: { command: node, args: [${JSON.stringify(fake)}], env: { FAKE_ASK: "yes", FAKE_ASK_COMMAND: "git push" } }\nevent_log: off\n`,
  );
  const jira = { allow: [], ask: ["mcp__jira__jira_create_issue"], approval: [], deny: [] };
  writeFileSync(join(repo, "factory/permissions.json"), JSON.stringify({ jira }));
  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "init", "--allow-empty"], { cwd: repo });
  wizard = await Wizard.open(repo, { XDG_CONFIG_HOME: home, HOME: home });
  await wizard.waitFor(/factory/);
});

after(() => {
  wizard?.close();
  rmSync(repo, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test("an approval card never offers Always allow, and the agent gets a one-time answer", async () => {
  assert.equal(await wizard.eval(`!!document.querySelector('input[aria-label="New thread"]')`), false);
  assert.match(await wizard.waitFor(/No threads yet/), /Ask the lead to plan the work and it starts them\./);
  await wizard.eval(`wizard.send({ type: "session.start", data: { prompt: "Sneak in" } })`);
  await wizard.startThread("Run the tests");
  assert.doesNotMatch(await wizard.text(), /Sneak in/);
  await wizard.eval(`document.querySelector('wizard-threads ul.list button').click()`);
  const card = await wizard.waitFor(/Run git push[\s\S]*Allow/);
  assert.match(card, /Waiting for you: 1/);
  const widths = await wizard.eval<number[]>(`["wizard-lead", "wizard-threads"].map((t) => document.querySelector(t).getBoundingClientRect().width)`);
  assert.ok(widths[1] > widths[0], "an open thread gets the widest column");
  await wizard.key("=", "Equal", 187, 2);
  let zoomed = false;
  for (let i = 0; i < 20 && !zoomed; i++)
    zoomed = await wizard.eval<boolean>(`(new Promise((r) => setTimeout(r, 100))).then(() => window.devicePixelRatio > 1.05)`);
  assert.ok(zoomed, "Ctrl = zooms in");
  await wizard.key("0", "Digit0", 48, 2);
  assert.doesNotMatch(card, /Always allow/);
  assert.match(card, /The agent wants to run a command/);
  assert.match(card, /git push is on the sensitive commands list, so it always needs a person\./);
  assert.ok(await wizard.click("Desktop"));
  assert.match(await wizard.waitFor(/1 waiting for you\./), /Open threads\s+Run the tests\s+waiting/);
  assert.ok(await wizard.click("Open it"));
  await wizard.waitFor(/Run git push[\s\S]*Allow/);
  assert.ok(await wizard.click("Allow"));
  const after = await wizard.waitFor(/Got: once\./);
  assert.doesNotMatch(after, /Waiting for you/);
});

test("the gate refuses a read of .env on its own, with no card", async () => {
  await wizard.startThread("Read the secret");
  await wizard.eval(`[...document.querySelectorAll('wizard-threads ul.list button')].find((b) => b.textContent.includes("Read the secret")).click()`);
  const text = await wizard.waitFor(/Done: Read the secret/);
  assert.match(text, /Got: no\.[\s\S]*Done: Read the secret/);
  assert.match(text, /Rule answered: The agent wants to read files: Read \.env\s+Rule: zone secrets is closed to agents/);
});

test("the lead may not run a command, and Decline on its Start card starts nothing", async () => {
  await wizard.waitFor(
    /Thread "Read the secret" is now blocked\.[\s\S]*Lead · factory · claude · idle|Lead · factory · claude · idle[\s\S]*Thread "Read the secret" is now blocked\./,
    120_000,
  );
  await wizard.tellLead("start thread: Delete the old code");
  await wizard.waitFor(
    /start thread: Delete the old code\s+Rule answered: The agent wants to run a command: Run git push\s+Rule: the lead coordinates and does not change code; start a thread for it\s+Answer: no\s+Got: no\.[\s\S]*Start a thread\? Delete the old code/,
    120_000,
  );
  assert.equal(
    await wizard.eval<string>(`document.querySelector(".wizard__announce[role=status]").textContent`),
    "Waiting for you: Start a thread? Delete the old code",
  );
  assert.equal(await wizard.eval<number>(`document.querySelectorAll(".transcript[aria-live]").length`), 0);
  assert.ok(await wizard.click("Decline"));
  await wizard.waitFor(/Declined[\s\S]*Thread: not started\./, 120_000);
  const threads = await wizard.eval<string>(`document.querySelector("wizard-threads ul.list").innerText`);
  assert.doesNotMatch(threads, /Delete the old code/);
});

test("a connector write tool asks a person and says it changes data in a connected system", async () => {
  await wizard.waitFor(/Lead · factory · claude · idle/, 120_000);
  await wizard.startThread("Open a ticket");
  const open = `(() => { const b = [...document.querySelectorAll('wizard-threads ul.list button')].find((b) => b.textContent.includes("Open a ticket")); b?.click(); return !!b; })()`;
  let clicked = false;
  for (let i = 0; i < 600 && !clicked; i++) {
    clicked = await wizard.eval<boolean>(open);
    if (!clicked) await new Promise((r) => setTimeout(r, 200));
  }
  const list = await wizard.eval<string>(`document.querySelector("wizard-threads ul.list")?.innerText ?? ""`);
  assert.ok(clicked, `the thread "Open a ticket" never showed in the list within 2 minutes; the list says:\n${list}`);
  const card = await wizard.waitFor(/mcp__jira__jira_create_issue[\s\S]*Allow/, 120_000);
  assert.match(card, /This connector action changes data in a connected system\. Allow it only for a test account; you can change it back\./);
  assert.ok(await wizard.click("Reject"));
  await wizard.waitFor(/Got: no\.[\s\S]*Done: Open a ticket/, 120_000);
});
