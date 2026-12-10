// Tests for the Wizard's verify loop (specs/verify-loop/proposal.md): the check runner ties results to a commit and a clean tree, and a thread
// shows old results as out of date and refuses a draft PR on uncommitted work. In the inner loop only tests that import a changed file run. A new file because test/checks.test.ts and test/wizard.test.ts are near the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as acp from "@agentclientprotocol/sdk";
import { headOf, isCurrent, readChecks, runChecks, DEFAULT_CHECKS } from "../wizard/server/checks.ts";
import { changedFiles, globToRegExp, needsAll, relatedTests } from "../wizard/server/related.ts";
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
  const [lint, factory] = readChecks([{ name: "lint", run: "npm run lint", related: "x {files}", tests: "t/*.ts" }, { name: "factory" }]);
  assert.deepEqual([lint.run, lint.related, lint.tests, factory.name, factory.run], ["npm run lint", "x {files}", "t/*.ts", "factory", undefined]);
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

test("related tests are the ones that import a changed file, directly or through other files", () => {
  const { dir, git } = tempRepo();
  const files: Record<string, string> = {
    "src/a.ts": "export const a = 1;\n",
    "src/b.ts": 'import { a } from "./a.js";\nexport const b = a;\n',
    "test/b.test.ts": 'import { b } from "../src/b.ts";\nvoid b;\n',
    "test/c.test.ts": "export {};\n",
    "test/feature/d.test.ts": 'import "../../src/a.ts";\n',
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  git("add", ".");
  git("commit", "-qm", "files");
  assert.deepEqual(relatedTests(dir, ["src/a.ts"]), ["test/b.test.ts", "test/feature/d.test.ts"]);
  assert.deepEqual(relatedTests(dir, ["src/a.ts"], "test/*.test.ts"), ["test/b.test.ts"]);
  assert.deepEqual(relatedTests(dir, ["test/c.test.ts"], "test/*.test.ts"), ["test/c.test.ts"]);
  assert.deepEqual(relatedTests(dir, ["README.md"]), []);
  assert.equal(needsAll(["src/a.ts", "package.json"]), true);
  assert.equal(needsAll(["src/a.ts", "docs/tsconfig.md"]), false);
  assert.ok(globToRegExp("**/*.ts").test("x/y/a.ts") && globToRegExp("**/*.ts").test("a.ts"));
  writeFileSync(join(dir, "src/a.ts"), "export const a = 2;\n");
  writeFileSync(join(dir, "new.md"), "x\n");
  assert.deepEqual(changedFiles(dir, "HEAD").sort(), ["new.md", "src/a.ts"]);
});

test("in the inner loop a check runs only related tests, all of them when config changed, and none when nothing imports the change", async () => {
  const { dir, git } = tempRepo();
  mkdirSync(join(dir, "test"));
  writeFileSync(join(dir, "test/a.test.ts"), 'import "../a.ts";\n');
  git("add", ".");
  git("commit", "-qm", "test");
  const base = headOf(dir).commit;
  const steps = [{ name: "tests", run: node("console.log('full'); process.exit(1)"), related: `${node("console.log('ran ' + process.argv.slice(1).join(' '))")} {files}`, tests: "test/*.test.ts" }];
  const none = await runChecks(dir, dir, base, steps, "related");
  assert.deepEqual([none.scope, none.ok, none.results[0].details], ["related", true, ["no tests import the changed files"]]);
  writeFileSync(join(dir, "a.ts"), "export const a = 1;\n");
  const some = await runChecks(dir, dir, base, steps, "related");
  assert.match(some.output, /ran test\/a\.test\.ts/);
  assert.equal(some.ok, true);
  writeFileSync(join(dir, "package.json"), "{}\n");
  const all = await runChecks(dir, dir, base, steps, "related");
  assert.match(all.output, /full/);
  assert.equal(all.ok, false);
  assert.equal((await runChecks(dir, dir, base, steps)).scope, "full");
});
