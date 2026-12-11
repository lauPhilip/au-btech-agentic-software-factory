// Tests for the Wizard's verify loop (specs/verify-loop/proposal.md): the check runner ties results to a commit and a clean tree, and a thread
// shows old results as out of date and refuses a draft PR on uncommitted work. In the inner loop only tests that import a changed file run,
// failed checks go back to the agent within a retry budget, a verifier thread checks the commit on its own,
// and accepting a proposal or a change records the commit, checks and verdict it was based on. A new file because test/checks.test.ts and test/wizard.test.ts are near the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as acp from "@agentclientprotocol/sdk";
import { factoryCommand, headOf, isCurrent, readChecks, runChecks, DEFAULT_CHECKS, type CheckRun } from "../wizard/server/checks.ts";
import { classify, nextStep, readTries } from "../wizard/server/repair.ts";
import { parseVerdict } from "../wizard/server/verify.ts";
import { saveCtrf } from "../wizard/server/ctrf.ts";
import { parseFindings, toSarif } from "../wizard/server/findings.ts";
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

test("a check run names its commit, runs every check at the same time in order, and keeps the tail of each failure", async () => {
  const { dir, git } = tempRepo();
  const steps = [
    { name: "lint", run: node("setTimeout(() => console.log('fine'), 1000)") },
    { name: "tests", run: node("setTimeout(() => { console.log('1 failed'); process.exit(1) }, 1000)") },
    { name: "base", run: `git cat-file -t {base}` },
  ];
  const base = headOf(dir).commit;
  const started = Date.now();
  const run = await runChecks(dir, dir, base, steps);
  assert.ok(Date.now() - started < 1900, "two 1 s checks take about 1 s, not 2 s");
  assert.equal(run.commit, base);
  assert.equal(run.clean, true);
  assert.equal(run.ok, false);
  assert.deepEqual(run.results, [
    { name: "lint", ok: true, details: [] },
    { name: "tests", ok: false, details: ["1 failed"] },
    { name: "base", ok: true, details: [] },
  ]);
  assert.match(run.output, /^\$ lint\nfine\n[\s\S]*\$ tests\n1 failed\n[\s\S]*\$ base\n/);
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

test("a clean check run is saved as CTRF per commit, and a check that passes on a retry of the same commit is flaky", async () => {
  const { dir } = tempRepo();
  const out = mkdtempSync(join(tmpdir(), "ctrf-"));
  const flip = join(out, "flip");
  const steps = [{ name: "lint", run: node("console.log('fine')") }, { name: "tests", run: node(`const f=require('fs');if(!f.existsSync('${flip.replaceAll("\\", "/")}')){f.writeFileSync('${flip.replaceAll("\\", "/")}','');process.exit(1)}`) }];
  const first = await runChecks(dir, dir, headOf(dir).commit, steps);
  const path = saveCtrf(out, first)!;
  const report = JSON.parse(readFileSync(path, "utf8"));
  assert.equal(report.reportFormat, "CTRF");
  assert.equal(report.results.environment.commit, first.commit);
  assert.deepEqual([report.results.summary.passed, report.results.summary.failed], [1, 1]);
  assert.equal(typeof report.results.tests[0].duration, "number");
  saveCtrf(out, await runChecks(dir, dir, headOf(dir).commit, steps));
  const again = JSON.parse(readFileSync(path, "utf8")).results.tests[1];
  assert.deepEqual([again.status, again.flaky, again.retries], ["passed", true, 1]);
  assert.equal(saveCtrf(out, { ...first, clean: false }), undefined, "a run on uncommitted files is not saved");
});

test("the factory check uses the template's own CLI, else the repo's installed one, else the Wizard's copy, and says when it is the copy", async () => {
  const { dir } = tempRepo();
  const bundled = join(dir, "bundled.mjs");
  assert.equal(factoryCommand(dir, "b", bundled), undefined);
  const none = await runChecks(dir, dir, "b", DEFAULT_CHECKS, "full", bundled);
  assert.deepEqual([none.ok, none.results], [false, []]);
  assert.match(none.output, /Cannot find module agentic-software-factory: run npm ci/);
  writeFileSync(bundled, "console.log('✓ commits: no violations')\n");
  assert.equal(factoryCommand(dir, "b", bundled)?.bundled, true);
  const copy = await runChecks(dir, dir, headOf(dir).commit, DEFAULT_CHECKS, "full", bundled);
  assert.deepEqual(copy.results.map((r) => [r.name, r.ok]), [["factory-cli", true], ["commits", true]]);
  writeFileSync(join(dir, "package.json"), "{}");
  assert.equal(factoryCommand(dir, "b", bundled), undefined, "a Node repo must install its own CLI");
  mkdirSync(join(dir, "node_modules/agentic-software-factory/bin"), { recursive: true });
  writeFileSync(join(dir, "node_modules/agentic-software-factory/bin/factory.mjs"), "");
  assert.match(factoryCommand(dir, "b", bundled)!.command, /agentic-software-factory/);
  mkdirSync(join(dir, "node_modules/tsx/dist"), { recursive: true });
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "node_modules/tsx/dist/cli.mjs"), "");
  writeFileSync(join(dir, "src/cli.ts"), "");
  assert.match(factoryCommand(dir, "b", bundled)!.command, /cli\.ts"/);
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

const failing = (name: string, details: string[] = ["boom"]): CheckRun => ({
  commit: "c".repeat(40), clean: true, ok: false, scope: "related", output: "", results: [{ name: "lint", ok: true, details: [] }, { name, ok: false, details }],
});

test("the repair loop retries within the budget and sends what needs a person to a person", () => {
  const steps = [{ name: "tests", run: "x" }, { name: "deploy", run: "y", on_fail: "person" as const }];
  assert.deepEqual(nextStep({ ...failing("tests"), ok: true, results: [] }, steps, 2, 3), { kind: "none", tries: 0 });
  const first = nextStep(failing("tests"), steps, 0, 3);
  assert.equal(first.kind, "try");
  assert.equal(first.tries, 1);
  assert.match(first.kind === "try" ? first.prompt : "", /✗ tests\n  boom[\s\S]*\(try 1 of 3\)\.$/);
  const out = nextStep(failing("tests"), steps, 3, 3);
  assert.deepEqual(out.kind === "stop" && [out.data.reason, out.data.gap], ["budget", "tests still fails after 3 tries."]);
  const same = nextStep(failing("tests"), steps, 1, 3, failing("tests"));
  assert.deepEqual(same.kind === "stop" && [same.data.reason, same.data.gap], ["person", "The last fix changed nothing: tests still fails."]);
  assert.equal(nextStep(failing("tests", ["other"]), steps, 1, 3, failing("tests")).kind, "try");
  assert.equal(classify(failing("deploy"), steps).kind, "person");
  assert.match(classify(failing("autonomy"), steps).kind === "person" ? (classify(failing("autonomy"), steps) as { gap: string }).gap : "", /needs a person/);
  assert.deepEqual(classify({ ...failing("tests"), results: [] }, steps), { kind: "person", gap: "The checks could not run on this computer.", failed: [] });
  assert.deepEqual(nextStep(failing("tests"), steps, 0, 0), { kind: "none", tries: 0 });
  assert.deepEqual([readTries(undefined), readTries(5), readTries(-1), readTries("x")], [3, 5, 3, 3]);
  assert.throws(() => readChecks([{ name: "t", run: "x", on_fail: "never" }]), /on_fail/);
});

test("a thread hands failed checks back to the agent until the budget runs out, then stops as blocked", async () => {
  const { dir } = tempRepo();
  const prompts: string[] = [];
  const agent = () =>
    acp
      .agent({ name: "fixer" })
      .onRequest(acp.methods.agent.initialize, () => ({ protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: {} }))
      .onRequest(acp.methods.agent.session.new, () => ({ sessionId: "f1" }))
      .onRequest(acp.methods.agent.session.prompt, ({ params }) => {
        prompts.push(params.prompt.map((p) => (p.type === "text" ? p.text : "")).join(""));
        return { stopReason: "end_turn" as const };
      });
  const events: DeskEvent[] = [];
  const hub = new Hub(() => ({ type: "hello" }));
  hub.broadcast = (e) => void events.push(e);
  const config = { ...DEFAULT_CONFIG, repairTries: 2, checks: [{ name: "tests", run: node("console.log(Date.now()); process.exit(1)") }] };
  const sessions = new Sessions(dir, hub, config, () => ({ target: agent() }));
  await sessions.start("Change a");
  for (let i = 0; i < 500 && !events.some((e) => e.type === "repair.stop"); i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(prompts.length, 3);
  assert.match(prompts[2], /The checks failed at commit [0-9a-f]{7}[\s\S]*✗ tests[\s\S]*\(try 2 of 2\)\.$/);
  const stop = events.find((e) => e.type === "repair.stop")?.data as { reason: string; gap: string };
  assert.deepEqual([stop.reason, stop.gap], ["budget", "tests still fails after 2 tries."]);
  assert.equal(sessions.list()[0].state, "blocked");
  await sessions.closeAll();
  const [logFile] = readdirSync(join(dir, ".factory/wizard"));
  const lines = readFileSync(join(dir, ".factory/wizard", logFile), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const valid = new Ajv2020().compile(JSON.parse(readFileSync("factory/events.schema.json", "utf8")));
  assert.ok(lines.every((l) => valid(l)), JSON.stringify(valid.errors));
  assert.deepEqual(lines.filter((l) => l.type.startsWith("repair.")).map((l) => l.type), ["repair.try", "repair.try", "repair.stop"]);
});

test("the verdict is the last verdict line of the verifier's answer", () => {
  assert.equal(parseVerdict("Looks fine.\n\nVerdict: verified"), "verified");
  assert.equal(parseVerdict("**Verdict:** Not verified\n- point 1: no evidence"), "not verified");
  assert.equal(parseVerdict("Verdict: verified\nVerdict: not verifiable"), "not verifiable");
  assert.equal(parseVerdict("I could not decide."), undefined);
});

test("findings are the Finding lines of the verifier's answer, and convert to SARIF", () => {
  const found = parseFindings("Notes.\n- Finding: blocker security src/a.ts:12 Token is logged. Fix: drop the log line\nFinding: info docs README.md Typo in the title\nFinding: huge bug x.ts nope");
  assert.deepEqual(found.map((f) => [f.severity, f.category, f.file, f.line, f.message, f.fix]), [
    ["blocker", "security", "src/a.ts", 12, "Token is logged.", "drop the log line"],
    ["info", "docs", "README.md", undefined, "Typo in the title", undefined],
  ]);
  assert.equal(found[0].id, parseFindings("Finding: major security src/a.ts:30 Token is logged.")[0].id, "the id ignores severity and line, so a moved finding keeps it");
  const result = (toSarif("abc", found) as { runs: { results: Record<string, unknown>[] }[] }).runs[0].results;
  assert.deepEqual(result.map((r) => r.level), ["error", "note"]);
  assert.deepEqual(result[0].locations, [{ physicalLocation: { artifactLocation: { uri: "src/a.ts" }, region: { startLine: 12 } } }]);
});

test("a verifier thread checks the commit in its own worktree without the author's transcript, and its verdict lands on the author's thread", async () => {
  const { dir } = tempRepo();
  const prompts: { cwd: string; text: string }[] = [];
  const agent = () => {
    let cwd = "";
    return acp
      .agent({ name: "pair" })
      .onRequest(acp.methods.agent.initialize, () => ({ protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: {} }))
      .onRequest(acp.methods.agent.session.new, ({ params }) => ((cwd = params.cwd), { sessionId: "p1" }))
      .onRequest(acp.methods.agent.session.prompt, async ({ params, client }) => {
        const text = params.prompt.map((p) => (p.type === "text" ? p.text : "")).join("");
        prompts.push({ cwd, text });
        const answer = text.includes("You are the Verify station") ? "Ran the tests.\nFinding: major bug a.ts:1 The greeting is empty. Fix: say hello\nVerdict: not verified" : "my secret reasoning";
        await client.notify(acp.methods.client.session.update, { sessionId: params.sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: answer } } });
        return { stopReason: "end_turn" as const };
      });
  };
  const events: DeskEvent[] = [];
  const hub = new Hub(() => ({ type: "hello" }));
  hub.broadcast = (e) => void events.push(e);
  const sessions = new Sessions(dir, hub, { ...DEFAULT_CONFIG, checks: [{ name: "ok", run: node("") }] }, () => ({ target: agent() }));
  const author = await sessions.start("Change the greeting");
  for (let i = 0; i < 200 && !events.some((e) => e.type === "checks"); i++) await new Promise((r) => setTimeout(r, 10));
  await assert.rejects(sessions.verify(author), /run all checks/);
  const run = await sessions.check(author);
  const verifier = await sessions.verify(author);
  for (let i = 0; i < 300 && !events.some((e) => e.type === "verify.verdict"); i++) await new Promise((r) => setTimeout(r, 10));
  const verdict = events.find((e) => e.type === "verify.verdict");
  const { findings, counts, ...rest } = verdict?.data as { findings: { file: string; line: number; fix: string }[]; counts: Record<string, number> };
  assert.deepEqual([verdict?.session, rest], [author, { commit: run.commit, verdict: "not verified", verifier }]);
  assert.deepEqual([findings[0].file, findings[0].line, findings[0].fix, counts.major], ["a.ts", 1, "say hello", 1]);
  const sarif = JSON.parse(readFileSync(join(dir, `.factory/results/${run.commit}-verify.sarif.json`), "utf8"));
  assert.equal(sarif.runs[0].results[0].level, "error");
  const asked = prompts.find((p) => p.text.includes("You are the Verify station"))!;
  assert.match(asked.text, /^Verify [0-9a-f]{7}: Change the greeting\n[\s\S]*Check commit [0-9a-f]{40}[\s\S]*The task was: Change the greeting[\s\S]*Verdict: verified, Verdict: not verified/);
  assert.doesNotMatch(asked.text, /secret reasoning/);
  const tree = sessions.list().find((s) => s.id === verifier)!.worktree;
  assert.equal(asked.cwd, tree);
  assert.equal(headOf(tree).commit, run.commit);
  assert.equal(execFileSync("git", ["-C", tree, "branch", "--show-current"], { encoding: "utf8" }).trim(), "");
  const authorTree = sessions.list().find((s) => s.id === author)!.worktree;
  mkdirSync(join(authorTree, "specs/greet"), { recursive: true });
  writeFileSync(join(authorTree, "specs/greet/proposal.md"), "# Proposal: greet\n\n- **Status:** draft\n");
  await sessions.decide(author, "specs/greet/proposal.md", "approved", "fine");
  await sessions.closeAll();
  const logs = readdirSync(join(dir, ".factory/wizard")).flatMap((f) => readFileSync(join(dir, ".factory/wizard", f), "utf8").trim().split("\n").map((l) => JSON.parse(l)));
  const valid = new Ajv2020().compile(JSON.parse(readFileSync("factory/events.schema.json", "utf8")));
  assert.ok(logs.every((l) => valid(l)), JSON.stringify(valid.errors));
  assert.deepEqual(logs.filter((l) => l.type.startsWith("verify.")).map((l) => [l.type, l.session]), [["verify.started", author], ["verify.verdict", author]]);
  const accepted = logs.find((l) => l.type === "acceptance");
  assert.equal(accepted.actor, "human");
  assert.deepEqual([accepted.data.what, accepted.data.decision, accepted.data.path, accepted.data.commit, accepted.data.clean], ["proposal", "approved", "specs/greet/proposal.md", run.commit, false]);
  assert.deepEqual(accepted.data.checks, { commit: run.commit, ok: true, scope: "full", current: false });
  assert.deepEqual([accepted.data.verdict.verdict, accepted.data.verdict.current, accepted.data.verdict.findings.length], ["not verified", false, 1]);
});
