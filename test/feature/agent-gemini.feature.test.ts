// Feature test with the real Gemini CLI (the pinned version from factory/wizard.yaml, installed by the Wizard): when the Wizard checks the
// agent, Gemini must not print "folder is not trusted", "untrusted folder" or "Ripgrep is not available". It prints them on every start when
// the Wizard leaves its own GEMINI_CLI_HOME untrusted and its rg lookup on. Agents write to the Wizard's stderr, so the test reads that.
// Gemini is fetched once first: on a cold npx cache the Wizard's parallel agent checks race in npx (ENOTEMPTY) and the check fails. On Windows
// Gemini's node can outlive npx and hold the temp repo and the Wizard's stderr, so the test closes that pipe and a busy folder is no failure.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { openWizard, type Wizard } from "./wizard.ts";

const gemini = readFileSync("factory/wizard.yaml", "utf8").replaceAll("\r\n", "\n").match(/^ {2}gemini:\n(?: {4}.*\n)+/m)![0];
let wizard: Wizard;
let stderr = "";

before(async () => {
  execSync(`npx -y ${gemini.match(/@google\/gemini-cli@[\w.-]+/)![0]} --version`, { stdio: "ignore", timeout: 240_000 });
  wizard = await openWizard({ files: { "factory/wizard.yaml": `agent: gemini\nagents:\n${gemini}event_log: off\n` } });
  wizard.app.process().stderr?.on("data", (d) => (stderr += String(d)));
});

after(async () => {
  wizard?.app.process().stderr?.destroy();
  await wizard?.close().catch((e: NodeJS.ErrnoException) => {
    if (process.platform !== "win32" || e.code !== "EBUSY") throw e;
  });
});

test("the real Gemini agent starts in the Wizard without trust or ripgrep warnings", async () => {
  const state = /gemini \(default\) · (not signed in|signed in|status unknown|can't start)/;
  await wizard.page.waitForFunction((s) => [...document.querySelectorAll("option")].some((o) => new RegExp(s).test(o.textContent ?? "")), state.source, { timeout: 240_000 });
  await new Promise((r) => setTimeout(r, 3_000));
  assert.doesNotMatch(stderr, /not trusted|untrusted folder|Ripgrep is not available/);
  assert.match(await wizard.page.locator("option", { hasText: "gemini" }).first().textContent() ?? "", /not signed in|signed in|status unknown/);
});
