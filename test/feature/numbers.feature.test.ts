// Feature test for the Numbers page, opened from the Desktop: the real Wizard opens a repo whose event log has one thread with tokens and a failed check. The
// page shows the measures from that log and git, cost per zone, autonomy advice per zone, and the measures that need GitHub. Three more logs fail the same
// lint rule, so the page shows it as a repeated mistake and logs lesson.suggested once. A permission answered after 3 minutes shows as decision latency.
// The Project page's readiness box names what blocks agents in that repo: it has no tests check, and lint runs an npm script it lacks.
// Try each check runs the checks once in the background, with the loading ticker, and shows the one that already fails. A saved replay run shows under Replay,
// and Replay 10 changes says it needs a check with a related command.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { remove, Wizard } from "./cdp.ts";

const fake = resolve("test/feature/fake-agent.mjs");
let repo: string;
let home: string;
let wizard: Wizard;

before(async () => {
  repo = mkdtempSync(join(tmpdir(), "wizard-repo-"));
  home = mkdtempSync(join(tmpdir(), "wizard-home-"));
  cpSync("factory", join(repo, "factory"), { recursive: true });
  cpSync("rules", join(repo, "rules"), { recursive: true });
  const checks = `checks:\n  - { name: lint, run: npm run lint }\n  - { name: style, run: 'node -e "process.exit(1)"' }\n`;
  writeFileSync(
    join(repo, "factory/wizard.yaml"),
    `agent: claude\nagents:\n  claude: { command: node, args: [${JSON.stringify(fake)}] }\nevent_log: off\n${checks}`,
  );
  mkdirSync(join(repo, ".factory/wizard"), { recursive: true });
  const line = (type: string, data: unknown, zone?: string) =>
    JSON.stringify({ schema: 1, at: "2030-01-01T00:00:00Z", session: "t1", type, actor: "wizard", ...(zone ? { zone } : {}), data });
  writeFileSync(
    join(repo, ".factory/wizard/t1.jsonl"),
    [
      line("session.started", {}),
      line("permission.auto", {}, "docs"),
      line("agent.usage", { seconds: 240, tokens: { total: 9000 } }),
      line("checks", { ok: false }),
    ].join("\n"),
  );
  const ask = (minute: number, type: string, data: unknown) =>
    JSON.stringify({ schema: 1, at: `2030-01-01T00:0${minute}:00Z`, session: "t1", type, actor: "wizard", data });
  writeFileSync(
    join(repo, ".factory/wizard/t1-asks.jsonl"),
    [ask(1, "permission.request", { id: "p" }), ask(4, "permission.answer", { id: "p", by: "human" })].join("\n"),
  );
  const now = new Date().toISOString();
  const lint = (n: number) =>
    JSON.stringify({
      schema: 1,
      at: now,
      session: `l${n}`,
      type: "checks",
      actor: "gate",
      data: { ok: false, results: [{ name: "lint", ok: false, details: [`src/f${n}.ts:${n}:1  error  'v${n}' is defined but never used  no-unused-vars`] }] },
    });
  for (const n of [1, 2, 3]) writeFileSync(join(repo, `.factory/wizard/l${n}.jsonl`), lint(n));
  const run = {
    at: "2030-01-02T09:30:00.000Z",
    agent: "claude",
    model: "opus",
    solved: 1,
    changes: [
      { pr: 4, solved: true, minutes: 3 },
      { pr: 5, solved: false, minutes: 7 },
    ],
  };
  mkdirSync(join(repo, ".factory/replay"), { recursive: true });
  writeFileSync(join(repo, ".factory/replay/2030-01-02-claude.json"), JSON.stringify(run));
  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "init", "--allow-empty"], { cwd: repo });
  wizard = await Wizard.open(repo, { XDG_CONFIG_HOME: home, HOME: home });
  await wizard.waitFor(/factory/);
});

after(() => {
  wizard?.close();
  remove(repo, home);
});

test("the Numbers page shows the factory measures from the local log and git", async () => {
  assert.ok(await wizard.click("Desktop"));
  assert.ok(await wizard.click("Numbers"));
  const page = await wizard.waitFor(/From 1 threads in this repo's local event log/);
  assert.match(page, /Check failure rate\s+100%/);
  assert.match(page, /Tokens per thread\s+9000/);
  assert.match(page, /Rules turned into checks\s+\d+%/);
  assert.match(page, /Lead time\s+needs GitHub/);
  assert.match(page, /Wait for a permission answer\s+3 min/);
  assert.match(page, /Hand-offs per thread\s+1/);
  assert.match(page, /docs\s+1\s+9000\s+4 min/);
  assert.match(page, /Autonomy advice[\s\S]*governance\s+manual\s+keep\s+0\s+0\s+needs GitHub\s+0 of 20 merged agent PRs so far/);
  assert.match(page, /Repeated mistakes\s+Check "lint" failed in 3 threads: <file> error … is defined but never used no-unused-vars/);
  assert.match(page, /Add a line to AGENTS\.md or rules\//);
});

test("the Numbers page lists replay runs, and a replay needs a related test command", async () => {
  const page = await wizard.waitFor(/Replays your own merged changes[\s\S]*Replay 10 changes/);
  assert.match(page, /2030-01-02 09:30\s+claude \(opus\)\s+1 of 2\s+7/);
  assert.ok(await wizard.click("Replay 10 changes"));
  await wizard.waitFor(/Replay needs a check with a related command/);
});

test("the Project page's readiness box says what blocks agents", async () => {
  assert.ok(await wizard.openPage("Project"));
  assert.ok(await wizard.click("Check readiness"));
  const page = await wizard.waitFor(/thing\(s\) block agents\./);
  assert.match(page, /✗ tests: no tests check, so agents cannot show a change works/);
  assert.match(page, /Fix: add a check with run: and tests: under checks in factory\/wizard\.yaml/);
  assert.match(page, /✓ zones: agents may work in/);
  assert.match(page, /✗ check lint: runs the npm script "lint", which package\.json does not have/);
  await wizard.eval(
    `(() => { window.seen = []; new MutationObserver(() => { for (const el of document.querySelectorAll(".loader[role=status]")) window.seen.push(el.textContent.trim() + "|" + el.querySelectorAll(".tick b").length); }).observe(document.body, { childList: true, subtree: true }); })()`,
  );
  assert.ok(await wizard.click("Try each check"));
  const tried = await wizard.waitFor(/✗ check style: fails before any agent change/);
  assert.doesNotMatch(tried, /Press Try each check/);
  assert.ok(
    (await wizard.eval<string[]>("window.seen")).includes("Trying each check. This can take a few minutes.|3"),
    "the loading ticker shows while checks run",
  );
});
