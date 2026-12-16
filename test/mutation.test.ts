// Tests for opt-in mutation testing on changed files (specs/proof): the setting, scoring a mutation-testing-elements report, and a run in a
// temp worktree with a stand-in for Stryker. A new file because mutation testing is a new module and test/verify.test.ts is full.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readMutation, runMutation, scoreReport } from "../wizard/server/mutation.ts";

const FAKE = `import { writeFileSync } from "node:fs";
const files = process.argv.slice(2);
const mutants = (n) => [...Array(n).fill({ status: "Killed" }), { status: "Survived" }, { status: "CompileError" }];
writeFileSync("report.json", JSON.stringify({ files: Object.fromEntries(files.map((f, i) => [process.cwd() + "/" + f, { mutants: mutants(i === 0 ? 1 : 9) }])) }));
`;

test("mutation testing is off unless set, and needs a command with {files} and a report", () => {
  assert.equal(readMutation(undefined), undefined);
  assert.deepEqual(readMutation({ run: "npx stryker run --mutate {files}", report: "reports/mutation/mutation.json" }), {
    run: "npx stryker run --mutate {files}",
    report: "reports/mutation/mutation.json",
    minScore: 60,
  });
  assert.equal(readMutation({ run: "x {files}", report: "r.json", min_score: 80 })?.minScore, 80);
  assert.throws(() => readMutation({ run: "npx stryker run", report: "r.json" }), /needs a run command with \{files\}/);
  assert.throws(() => readMutation({ run: "x {files}" }), /needs report/);
});

test("a report scores each changed file, and files under the bar are low", () => {
  const report = {
    files: {
      "C:\\repo\\src\\a.ts": {
        mutants: [{ status: "Killed" }, { status: "Timeout" }, { status: "Survived" }, { status: "NoCoverage" }, { status: "Ignored" }],
      },
      "src/b.ts": { mutants: [{ status: "Killed" }] },
    },
  };
  assert.deepEqual(scoreReport(report, ["src/a.ts", "src/b.ts", "src/none.ts"], 60), {
    files: [
      { file: "src/a.ts", score: 50, survived: 2 },
      { file: "src/b.ts", score: 100, survived: 0 },
    ],
    low: ["src/a.ts"],
  });
});

test("the run uses only changed source files, at the commit, in a temp worktree", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mutation-"));
  const git = (...a: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).trim();
  git("init", "-q");
  mkdirSync(join(dir, "src"));
  mkdirSync(join(dir, "test"));
  writeFileSync(join(dir, ".gitignore"), ".factory/\n");
  writeFileSync(join(dir, "mut.mjs"), FAKE);
  writeFileSync(join(dir, "src/a.ts"), "export const a = 1;\n");
  git("add", ".");
  git("commit", "-qm", "base");
  const base = git("rev-parse", "HEAD");
  writeFileSync(join(dir, "src/a.ts"), "export const a = 2;\n");
  writeFileSync(join(dir, "src/b.ts"), "export const b = 2;\n");
  writeFileSync(join(dir, "src/b.scss"), "a {}\n");
  writeFileSync(join(dir, "test/a.test.ts"), "x\n");
  git("add", ".");
  git("commit", "-qm", "change");
  const commit = git("rev-parse", "HEAD");
  const config = { run: `"${process.execPath}" mut.mjs {files}`, report: "report.json", minScore: 60 };
  const job = { repo: dir, worktrees: ".factory/worktrees", worktree: dir, base, commit, config, tests: "test/*.test.ts" };
  const result = await runMutation(job);
  assert.deepEqual(result, {
    commit,
    files: [
      { file: "src/a.ts", score: 50, survived: 1 },
      { file: "src/b.ts", score: 90, survived: 1 },
    ],
    low: ["src/a.ts"],
  });
  assert.deepEqual(readdirSync(join(dir, ".factory/worktrees")), []);
  const missing = await runMutation({ ...job, config: { ...config, report: "nope.json" } });
  assert.equal(missing.error, "no report at nope.json");
  assert.deepEqual((await runMutation({ ...job, base: commit })).files, []);
});
