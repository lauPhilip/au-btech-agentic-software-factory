// Tests for the Wizard's verify loop (specs/verify-loop/proposal.md): the check runner ties results to a commit and a clean tree, and a thread
// shows old results as out of date and refuses a draft PR on uncommitted work. A new file because test/checks.test.ts and test/wizard.test.ts are near the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as acp from "@agentclientprotocol/sdk";
import { headOf, isCurrent, readChecks, runChecks, DEFAULT_CHECKS } from "../wizard/server/checks.ts";
import { Hub, type DeskEvent } from "../wizard/server/hub.ts";
import { DEFAULT_CONFIG, Sessions } from "../wizard/server/sessions.ts";

const node = (code: string) => `"${process.execPath}" -e "${code}"`;

function tempRepo(): { dir: string; git: (...args: string[]) => string } {
  const dir = mkdtempSync(join(tmpdir(), "verify-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" });
  git("init", "-q");
  writeFileSync(join(dir, "a.ts"), "export {};\n");
  git("add", ".");
  git("commit", "-qm", "init");
  return { dir, git };
}

const quietAgent = () =>
  acp
    .agent({ name: "quiet" })
    .onRequest(acp.methods.agent.initialize, () => ({ protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: {} }))
    .onRequest(acp.methods.agent.session.new, () => ({ sessionId: "q1" }))
    .onRequest(acp.methods.agent.session.prompt, () => ({ stopReason: "end_turn" as const }));

test("checks come from wizard.yaml, and each one needs a name and a command", () => {
  assert.deepEqual(readChecks(undefined), DEFAULT_CHECKS);
  assert.deepEqual(readChecks([{ name: "lint", run: "npm run lint" }, { name: "factory" }]), [{ name: "lint", run: "npm run lint" }, { name: "factory", run: undefined }]);
  assert.throws(() => readChecks([{ run: "x" }]), /needs a name/);
  assert.throws(() => readChecks([{ name: "lint" }]), /needs a run command/);
});

test("a check run names its commit, runs every check, and keeps the tail of each failure", async () => {
  const { dir, git } = tempRepo();
  const steps = [
    { name: "lint", run: node("console.log('fine')") },
    { name: "tests", run: node("console.log('1 failed'); process.exit(1)") },
    { name: "base", run: `git cat-file -t {base}` },
  ];
  const base = headOf(dir).commit;
  const run = await runChecks(dir, dir, base, steps);
  assert.equal(run.commit, base);
  assert.equal(run.clean, true);
  assert.equal(run.ok, false);
  assert.deepEqual(run.results, [
    { name: "lint", ok: true, details: [] },
    { name: "tests", ok: false, details: ["1 failed"] },
    { name: "base", ok: true, details: [] },
  ]);
  assert.match(run.output, /\$ tests\n1 failed/);
  assert.ok(isCurrent(run, dir));

  writeFileSync(join(dir, "a.ts"), "export const a = 1;\n");
  assert.equal(isCurrent(run, dir), false, "uncommitted changes make it out of date");
  const dirty = await runChecks(dir, dir, base, steps.slice(0, 1));
  assert.equal(dirty.clean, false);
  assert.equal(isCurrent(dirty, dir), false, "a run on uncommitted files never counts");
  git("commit", "-qam", "next");
  assert.equal(isCurrent(run, dir), false, "a new commit makes an old pass out of date");
  const missing = await runChecks(dir, dir, base, [{ name: "gone", run: "no-such-command-here" }]);
  assert.equal(missing.ok, false);
  assert.equal(missing.results[0].details.length > 0, true);
});

test("a thread marks old checks out of date and refuses a draft PR with uncommitted work", async () => {
  const { dir } = tempRepo();
  const events: DeskEvent[] = [];
  const hub = new Hub(() => ({ type: "hello" }));
  hub.broadcast = (e) => void events.push(e);
  const config = { ...DEFAULT_CONFIG, eventLog: "off" as const, checks: [{ name: "ok", run: node("") }] };
  const sessions = new Sessions(dir, hub, config, () => ({ target: quietAgent() }));
  const id = await sessions.start("Change a");
  const [{ worktree }] = sessions.list();
  for (let i = 0; i < 200 && !events.some((e) => e.type === "checks"); i++) await new Promise((r) => setTimeout(r, 10));
  const first = events.find((e) => e.type === "checks")?.data as { ok: boolean; commit: string; clean: boolean };
  assert.deepEqual([first.ok, first.clean, first.commit], [true, true, headOf(worktree).commit]);

  writeFileSync(join(worktree, "a.ts"), "export const a = 2;\n");
  sessions.review(id);
  const stale = events.filter((e) => e.type === "checks").at(-1)?.data as { stale?: boolean };
  assert.equal(stale.stale, true);
  await assert.rejects(sessions.openPr(id), /uncommitted changes/);
  await sessions.closeAll();
});
