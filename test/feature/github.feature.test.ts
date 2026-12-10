// Feature test for the GitHub row in the Agents tab: the real Wizard runs with a fake `gh` first on PATH. The row says GitHub is not
// signed in and offers the sign-in button; once the fake gh is signed in, Check again shows the account. Linux and macOS only (sh script).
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

test("the GitHub row shows the sign-in state of the GitHub CLI and offers to sign in", { skip: process.platform === "win32" }, async () => {
  assert.ok(await wizard.click("Agents"));
  const out = await wizard.waitFor(/GitHub\s+Not signed in\. The lead and threads need this/);
  assert.match(out, /Sign in to GitHub/);
  writeFileSync(login, "yes");
  const agentsCheck = `[...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Check again").at(-1)?.click() === undefined`;
  assert.ok(await wizard.eval<boolean>(agentsCheck));
  const done = await wizard.waitFor(/GitHub\s+Signed in as tester\./);
  assert.doesNotMatch(done, /Sign in to GitHub/);
});
