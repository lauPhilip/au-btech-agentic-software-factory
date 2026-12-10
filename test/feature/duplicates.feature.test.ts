// Feature test for duplicate work: the real Wizard runs with a fake `gh` first on PATH that lists one open pull request for issue #12.
// Starting a thread on #12 is refused with a line that names that pull request; a thread on another issue starts and is refused a second
// time. Only the lead starts threads, so the test starts them through the bridge. Linux and macOS only (sh script).
import { after, before, test } from "node:test";
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { Wizard } from "./cdp.ts";

const fake = resolve("test/feature/fake-agent.mjs");
let repo: string;
let home: string;
let wizard: Wizard;

const start = async (prompt: string) => {
  await wizard.eval(`wizard.send({ type: "session.start", data: { prompt: ${JSON.stringify(prompt)} } })`);
};

before(async () => {
  repo = mkdtempSync(join(tmpdir(), "wizard-repo-"));
  home = mkdtempSync(join(tmpdir(), "wizard-home-"));
  cpSync("factory", join(repo, "factory"), { recursive: true });
  const bin = join(home, "bin");
  mkdirSync(bin);
  const list = JSON.stringify([{ number: 40, title: "(fix): dates", body: "Closes #12", html_url: "https://github.com/o/r/pull/40", head: { ref: "fix-dates" } }]);
  writeFileSync(join(bin, "gh"), `#!/bin/sh\nif [ "$1" = "api" ]; then echo '${list}'; exit 0; fi\nexit 1\n`);
  chmodSync(join(bin, "gh"), 0o755);
  writeFileSync(join(repo, "factory/wizard.yaml"), `agent: claude\nagents:\n  claude: { command: node, args: [${JSON.stringify(fake)}] }\nevent_log: off\n`);
  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "init", "--allow-empty"], { cwd: repo });
  wizard = await Wizard.open(repo, { XDG_CONFIG_HOME: home, HOME: home, PATH: `${bin}${delimiter}${process.env.PATH}` });
  await wizard.waitFor(/factory/);
});

after(() => {
  wizard?.close();
  rmSync(repo, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

test("a thread on an issue with an open pull request or thread is refused and says which", { skip: process.platform === "win32" }, async () => {
  await start("Fix the date format, closes #12");
  await wizard.waitFor(/Not started: pull request #40 already works on #12 \(https:\/\/github\.com\/o\/r\/pull\/40\); continue on its branch fix-dates instead\./);
  await start("Add a currency field, closes #13");
  await wizard.waitFor(/Add a currency field, closes #13/);
  await start("Currency field again #13");
  await wizard.waitFor(/Not started: thread "Add a currency field, closes #13" already works on #13/);
});
