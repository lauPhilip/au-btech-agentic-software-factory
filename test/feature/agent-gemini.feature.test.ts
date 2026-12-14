// Feature test with the real Gemini CLI (the version pinned in factory/wizard.yaml): when the Wizard checks the agent, Gemini must not print
// "folder is not trusted", "untrusted folder" or "Ripgrep is not available". It prints them on every start when the Wizard leaves its own
// GEMINI_CLI_HOME untrusted and its rg lookup on. Agents write to the Wizard's stderr, so the test reads that. Gemini is installed into a
// temp folder first and started with node, so no npx or background install of the Wizard's runs during the test.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openPage, openWizard, type Wizard } from "./wizard.ts";

const spec = readFileSync("factory/wizard.yaml", "utf8").match(/@google\/gemini-cli@[\w.-]+/)![0];
const dir = mkdtempSync(join(tmpdir(), "gemini-cli-"));
let wizard: Wizard;
let stderr = "";

before(async () => {
  execSync(`npm install --prefix "${dir}" --no-save --no-audit --no-fund --no-package-lock ${spec}`, { stdio: "ignore", timeout: 280_000 });
  const bin = join(dir, "node_modules/@google/gemini-cli/bundle/gemini.js");
  const profile = `{ command: node, args: [${JSON.stringify(bin)}, "--acp"], key_env: GEMINI_API_KEY, home_env: GEMINI_CLI_HOME }`;
  wizard = await openWizard({ files: { "factory/wizard.yaml": `agent: gemini\nagents:\n  gemini: ${profile}\nevent_log: off\n` } });
  wizard.app.process().stderr?.on("data", (d) => (stderr += String(d)));
});

after(async () => {
  await wizard?.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test("the real Gemini agent starts in the Wizard without trust or ripgrep warnings", async () => {
  await openPage(wizard.page, "Project");
  const state = /gemini \(default\) · (not signed in|signed in|status unknown|can't start)/;
  await wizard.page.waitForFunction((s) => [...document.querySelectorAll("option")].some((o) => new RegExp(s).test(o.textContent ?? "")), state.source, { timeout: 240_000 });
  await new Promise((r) => setTimeout(r, 3_000));
  assert.doesNotMatch(stderr, /not trusted|untrusted folder|Ripgrep is not available/);
  assert.match(await wizard.page.locator("option", { hasText: "gemini" }).first().textContent() ?? "", /not signed in|signed in|status unknown/);
});
