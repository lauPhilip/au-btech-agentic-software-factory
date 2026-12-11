// Feature test for GitHub in the setup bar: the real Wizard runs with a fake `gh` first on PATH. The bar says GitHub is not signed in and
// offers the sign-in button; once the fake gh is signed in, Check again drops GitHub from the bar. The lead hears
// the GitHub state with a message when it is new, so it asks for sign-in before issue or PR work. Linux and macOS only (sh script).
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { Wizard } from "./cdp.ts";

const fake = resolve("test/feature/fake-agent.mjs");
let repo: string;
let home: string;
let wizard: Wizard;
let login: string;

before(async () => {
  repo = mkdtempSync(join(tmpdir(), "wizard-repo-"));
  home = mkdtempSync(join(tmpdir(), "wizard-home-"));
  cpSync("factory", join(repo, "factory"), { recursive: true });
  const bin = join(home, "bin");
  login = join(home, "gh-login");
  mkdirSync(bin);
  const gh = `#!/bin/sh\nif [ -f "${login}" ]; then echo "  Logged in to github.com account tester"; exit 0; fi\necho "You are not logged into any GitHub hosts."; exit 1\n`;
  writeFileSync(join(bin, "gh"), gh);
  chmodSync(join(bin, "gh"), 0o755);
  writeFileSync(join(repo, "factory/wizard.yaml"), `agent: claude\nagents:\n  claude: { command: node, args: [${JSON.stringify(fake)}] }\nevent_log: off\n`);
  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "init", "--allow-empty"], { cwd: repo });
  wizard = await Wizard.open(repo, { XDG_CONFIG_HOME: home, HOME: home, PATH: `${join(home, "bin")}${delimiter}${process.env.PATH}` });
  await wizard.waitFor(/factory/);
});

after(() => {
  wizard?.close();
  rmSync(repo, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

test("the setup bar shows GitHub while it is not signed in, and the lead hears the GitHub state", { skip: process.platform === "win32" }, async () => {
  await wizard.tellLead("plan the github issues");
  await wizard.waitFor(/Done: plan the github issues \(GitHub: not signed in\. Before you plan issue or pull request work, ask the user to click Sign in to GitHub in the setup bar at the top of the Wizard\.\)/);
  await wizard.tellLead("github once more");
  await wizard.waitFor(/Done: github once more \(no GitHub line\)/);
  const bar = `document.querySelector('aside[aria-label="Setup"]')?.innerText ?? ""`;
  for (let i = 0; i < 120 && !/GitHub:/.test(await wizard.eval<string>(bar)); i++) await new Promise((r) => setTimeout(r, 250));
  assert.match(await wizard.eval<string>(bar), /GitHub: Not signed in\. The lead and threads need this[\s\S]*Sign in to GitHub/);
  writeFileSync(login, "yes");
  const again = `(() => { const b = [...document.querySelectorAll('aside[aria-label="Setup"] button')].find((x) => x.textContent.trim() === "Check again"); b?.click(); return !!b; })()`;
  assert.ok(await wizard.eval<boolean>(again));
  for (let i = 0; i < 120 && /GitHub:/.test(await wizard.eval<string>(bar)); i++) await new Promise((r) => setTimeout(r, 250));
  assert.doesNotMatch(await wizard.eval<string>(bar), /GitHub:/);
  assert.equal(await wizard.eval<boolean>(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Sign in to GitHub")`), false);
  await wizard.tellLead("now the github issues");
  await wizard.waitFor(/Done: now the github issues \(GitHub: signed in as tester\. You and threads can open issues and pull requests\.\)/);
});
