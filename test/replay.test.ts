// Tests for replay part 1 in src/replay/pick.ts: it picks merged pull requests that changed code and tests and name an issue in their
// commits, counts the real change's code lines, builds the agent's prompt from the issue and scores an attempt against the real change.
// `factory replay --plan` prints the picks. In the Wizard, replay.run gives an in-process agent the code before the merge and the issue,
// runs the pull request's hidden tests, saves the run in .factory/replay/ and logs replay.finished.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { changeLines, formatPlan, pickChanges, replayPrompt, score } from "../src/replay/pick.ts";
import { factory } from "./cli-repo.ts";
import * as acp from "@agentclientprotocol/sdk";
import { Hub, type DeskEvent } from "../wizard/server/hub.ts";
import { readRuns, registerReplay } from "../wizard/server/replay.ts";

function history(): string {
  const dir = mkdtempSync(join(tmpdir(), "replay-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" });
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  git("init", "-q", "-b", "main");
  write("src/a.ts", "export const a = 1;\n");
  git("add", ".");
  git("commit", "-qm", "init");
  const pr = (n: number, branch: string, subject: string, files: Record<string, string>) => {
    git("checkout", "-qb", branch);
    for (const [path, text] of Object.entries(files)) write(path, text);
    git("add", ".");
    git("commit", "-qm", subject);
    git("checkout", "-q", "main");
    git("merge", "-q", "--no-ff", branch, "-m", `Merge pull request #${n} from me/${branch}`);
  };
  pr(10, "fix-a", "(fix): a is two (#7)", { "src/a.ts": "export const a = 2;\nexport const b = 3;\n", "test/a.test.ts": "// a\n" });
  pr(11, "docs", "(docs): readme (#8)", { "README.md": "# Hi\n" });
  pr(12, "no-issue", "(add): c without an issue", { "src/c.ts": "export {};\n", "test/c.test.ts": "// c\n" });
  pr(13, "add-d", "(add): d, refs #9", { "src/d.ts": "export const d = 4;\n", "src/d.test.ts": "// d\n" });
  return dir;
}

test("replay picks merged pull requests with code, tests and an issue, newest first", () => {
  const repo = history();
  try {
    const changes = pickChanges(repo);
    assert.deepEqual(changes.map((c) => [c.pr, c.issue, c.title, c.code, c.tests, c.lines]), [
      [13, 9, "d", ["src/d.ts"], ["src/d.test.ts"], 1],
      [10, 7, "a is two", ["src/a.ts"], ["test/a.test.ts"], 3],
    ]);
    assert.equal(pickChanges(repo, 1).length, 1);
    assert.equal(changeLines(repo, changes[1].parent, changes[1].merge), 3);
    assert.throws(() => changeLines(repo, "nope", changes[1].merge), /unknown revision/);
    assert.match(formatPlan(changes), /^#13 \(issue #9\) d: 1 code files, 1 test files, 1 lines$/m);
    assert.match(formatPlan([]), /No merged pull request/);
    assert.match(factory(repo, "replay", "--plan").out, /^#13 \(issue #9\) d:.*\n#10 \(issue #7\) a is two:/);
    assert.deepEqual(JSON.parse(factory(repo, "replay", "--plan", "--count", "1", "--json").out).map((c: { pr: number }) => c.pr), [13]);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("the replay prompt carries the issue, and a score compares the attempt with the real change", () => {
  const change = { pr: 10, issue: 7, title: "a is two", merge: "m", parent: "p", tests: ["test/a.test.ts"], code: ["src/a.ts"], lines: 4 };
  const prompt = replayPrompt(change, (path) => (path === "issues/7" ? { title: "A should be two", body: "It is one." } : {}));
  assert.match(prompt, /^Solve issue #7: A should be two\n\nIt is one\.\n/);
  assert.match(replayPrompt(change), /^Solve issue #7: a is two\n\n\(no issue text\)/);
  assert.deepEqual(score(change, { passed: 3, total: 3, lines: 6, seconds: 90, tokens: 1200 }), { solved: true, passRate: 1, sizeRatio: 1.5, minutes: 1.5, tokens: 1200 });
  assert.deepEqual(score(change, { passed: 1, total: 4, lines: 0, seconds: 30 }), { solved: false, passRate: 0.25, sizeRatio: 0, minutes: 0.5 });
  assert.equal(score({ ...change, lines: 0 }, { passed: 0, total: 0, lines: 2, seconds: 0 }).solved, false);
});

const fixer = (fix: boolean) => () => {
  let cwd = "";
  const target = acp
    .agent({ name: "fixer" })
    .onRequest(acp.methods.agent.initialize, () => ({ protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: {} }))
    .onRequest(acp.methods.agent.session.new, ({ params }) => ((cwd = params.cwd), { sessionId: "f1" }))
    .onRequest(acp.methods.agent.session.prompt, ({ params }) => {
      const text = params.prompt.map((p) => (p.type === "text" ? p.text : "")).join("");
      if (fix && text.includes("Solve issue #7")) writeFileSync(join(cwd, "src/a.mjs"), "export const a = 2;\n");
      return { stopReason: "end_turn" as const };
    });
  return { target };
};

function nodeRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "replay-run-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" });
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  git("init", "-q", "-b", "main");
  write("src/a.mjs", "export const a = 1;\n");
  write("factory/wizard.yaml", `checks:\n  - { name: tests, run: x, related: ${JSON.stringify(`"${process.execPath}" {files}`)} }\n`);
  write(".gitignore", ".factory/\n");
  git("add", ".");
  git("commit", "-qm", "init");
  git("checkout", "-qb", "fix");
  write("src/a.mjs", "export const a = 2;\n");
  write("test/a.test.mjs", 'import { a } from "../src/a.mjs";\nif (a !== 2) process.exit(1);\n');
  git("add", ".");
  git("commit", "-qm", "(fix): a is two (#7)");
  git("checkout", "-q", "main");
  git("merge", "-q", "--no-ff", "fix", "-m", "Merge pull request #10 from me/fix");
  return dir;
}

async function replay(repo: string, fix: boolean): Promise<DeskEvent[]> {
  const hub = new Hub(() => ({ type: "hello" }));
  const seen: DeskEvent[] = [];
  const logged: string[] = [];
  hub.attach((e) => void seen.push(e));
  registerReplay(hub, repo, (_s, type) => void logged.push(type), fixer(fix), () => ({ title: "A should be two", body: "It is one." }));
  const client = hub.attach(() => undefined);
  client.receive({ type: "replay.run", data: { count: 5 } });
  for (let i = 0; i < 200 && !seen.some((e) => e.type === "replay.done" || e.type === "error"); i++) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(logged, ["replay.finished"]);
  return seen;
}

test("the Wizard replays a change: the agent gets the issue, the hidden tests judge it, and the run is saved", async () => {
  const repo = nodeRepo();
  try {
    const solved = await replay(repo, true);
    assert.deepEqual(solved.find((e) => e.type === "replay.started")?.data, { agent: "claude", changes: [10] });
    assert.match(String((solved.find((e) => e.type === "replay.done")?.data as { text: string }).text), /^#10 \(issue #7\): solved, tests 100%, size 1x, [\d.]+ min\nclaude solved 1 of 1\. Saved to /);
    const missed = await replay(repo, false);
    assert.match(String((missed.find((e) => e.type === "replay.done")?.data as { text: string }).text), /not solved, tests 0%, size 0x/);
    assert.deepEqual(readRuns(repo).map((r) => r.solved), [0, 1]);
    assert.equal(execFileSync("git", ["-C", repo, "worktree", "list"], { encoding: "utf8" }).trim().split("\n").length, 1);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
