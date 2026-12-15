// Feature test for duplicate work: the real Wizard runs with a fake `gh` first on PATH that lists one open pull request for issue #12.
// Starting a thread on #12 is refused with a line that names that pull request; a thread on another issue starts and is refused a second
// time. Only the lead starts threads, so the test asks the fake lead to start them. Open draft PR on the started thread is held for proof, opened anyway with a
// reason, pushes its branch to origin and runs `gh pr create --draft` with the checks in the body. Linux and macOS only (sh script).
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { remove, Wizard } from "./cdp.ts";

const fake = resolve("test/feature/fake-agent.mjs");
let repo: string;
let home: string;
let wizard: Wizard;
let created: string;
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], { cwd, encoding: "utf8" });

before(async () => {
  repo = mkdtempSync(join(tmpdir(), "wizard-repo-"));
  home = mkdtempSync(join(tmpdir(), "wizard-home-"));
  cpSync("factory", join(repo, "factory"), { recursive: true });
  const bin = join(home, "bin");
  mkdirSync(bin);
  const list = JSON.stringify([
    { number: 40, title: "(fix): dates", body: "Closes #12", html_url: "https://github.com/o/r/pull/40", head: { ref: "fix-dates" } },
  ]);
  created = join(home, "pr-create.txt");
  const pr = `if [ "$1" = "pr" ]; then printf '%s\\n' "$@" > "${created}"; echo https://github.com/o/r/pull/41; exit 0; fi`;
  writeFileSync(join(bin, "gh"), `#!/bin/sh\nif [ "$1" = "api" ]; then echo '${list}'; exit 0; fi\n${pr}\nexit 1\n`);
  chmodSync(join(bin, "gh"), 0o755);
  const ok = JSON.stringify(`"${process.execPath}" -e ""`);
  writeFileSync(
    join(repo, "factory/wizard.yaml"),
    `agent: claude\nagents:\n  claude: { command: node, args: [${JSON.stringify(fake)}] }\nevent_log: off\nchecks:\n  - { name: lint, run: ${ok}, related: ${ok} }\n`,
  );
  git(repo, "init", "-q");
  git(repo, "commit", "-qm", "init", "--allow-empty");
  git(home, "init", "-q", "--bare", "origin.git");
  git(repo, "remote", "add", "origin", join(home, "origin.git"));
  wizard = await Wizard.open(repo, { XDG_CONFIG_HOME: home, HOME: home, PATH: `${bin}${delimiter}${process.env.PATH}` });
  await wizard.waitFor(/factory/);
});

after(() => {
  wizard?.close();
  remove(repo, home);
});

test("a thread on an issue with an open pull request or thread is refused and says which", { skip: process.platform === "win32" }, async () => {
  await wizard.tellLead("start thread: Fix the date format, closes #12");
  await wizard.waitFor(
    /Not started: pull request #40 already works on #12 \(https:\/\/github\.com\/o\/r\/pull\/40\); continue on its branch fix-dates instead\./,
  );
  await wizard.waitFor(/Thread: not started\./);
  await wizard.startThread("Add a currency field, closes #13");
  await wizard.tellLead("start thread: Currency field again #13");
  await wizard.waitFor(/Not started: thread "Add a currency field, closes #13" already works on #13/);
});

test("Open draft PR pushes the thread's branch and opens a draft with its checks", { skip: process.platform === "win32" }, async () => {
  await wizard.eval(`[...document.querySelectorAll('wizard-threads ul.list button')].find((b) => b.textContent.includes("Add a currency field")).click()`);
  await wizard.waitFor(/Done: Add a currency field/);
  const worktrees = join(repo, ".factory/worktrees");
  const tree = join(worktrees, readdirSync(worktrees)[0]);
  writeFileSync(join(tree, "currency.md"), "EUR\n");
  git(tree, "add", ".");
  git(tree, "commit", "-qm", "(add): currency");
  assert.ok(await wizard.click("Diff and checks"));
  assert.ok(await wizard.click("Refresh"));
  await wizard.waitFor(/currency\.md/);
  assert.ok(await wizard.click("Run all checks"));
  await wizard.waitFor(/Ready for a draft PR/);
  assert.ok(await wizard.click("Open draft PR"));
  await wizard.waitFor(/Proof: no Verify verdict/);
  await wizard.eval(`(() => { const i = document.querySelector("#proof-reason"); i.value = "docs only"; i.dispatchEvent(new Event("input")); })()`);
  assert.ok(await wizard.click("Open anyway"));
  await wizard.waitFor(/Draft PR opened/);
  const branch = git(tree, "branch", "--show-current").trim();
  assert.equal(git(join(home, "origin.git"), "branch", "--list", "--format=%(refname:short)", branch).trim(), branch);
  const args = readFileSync(created, "utf8");
  assert.ok(args.startsWith(`pr\ncreate\n--draft\n--head\n${branch}\n--title\nAdd a currency field, closes #13\n`), args);
  assert.match(args, /All checks passed in Factory Wizard at commit [0-9a-f]{40}\.\n\n- ✓ lint/);
  const link = await wizard.eval<string>(`[...document.querySelectorAll("a")].find((a) => a.textContent.includes("Draft PR opened"))?.href ?? ""`);
  assert.equal(link, "https://github.com/o/r/pull/41");
});
