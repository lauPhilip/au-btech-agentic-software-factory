// Tests for red then green (specs/proof): the Wizard runs a change's new and changed tests on the base commit to show they test the change.
// A new file because test/verify.test.ts is at the 300-line limit and red then green is its own station step.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { kindOf, redGreen, saveRedGreen, testStep } from "../wizard/server/redgreen.ts";

const CHECKS = [
  { name: "lint", run: "true" },
  { name: "tests", run: "true", related: `"${process.execPath}" --test {files}`, tests: "test/*.test.mjs" },
];
const assertTest = (file: string, value: number) =>
  `import { test } from "node:test";\nimport assert from "node:assert";\nimport { v } from "../src/${file}";\ntest("v", () => assert.equal(v, ${value}));\n`;

function setup(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "redgreen-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();
  const write = (all: Record<string, string>, root = dir) => {
    for (const [path, text] of Object.entries(all)) {
      mkdirSync(join(root, path, ".."), { recursive: true });
      writeFileSync(join(root, path), text);
    }
  };
  git("init", "-q");
  write({ ".gitignore": ".factory/\n", ...files });
  git("add", ".");
  git("commit", "-qm", "base");
  const base = git("rev-parse", "HEAD");
  const tree = join(dir, ".factory/worktrees/thread");
  git("worktree", "add", "-q", "-b", "t", tree);
  return { dir, base, tree, change: (all: Record<string, string>) => write(all, tree) };
}

test("kinds: red then green, red weak, pins and always green", () => {
  assert.deepEqual(
    [kindOf("fail", false, false), kindOf("fail", true, false), kindOf("pass", false, true), kindOf("pass", false, false)],
    ["red-green", "red-weak", "pins", "always-green"],
  );
  assert.equal(testStep(CHECKS)?.name, "tests");
  assert.equal(testStep([{ name: "lint", run: "true" }]), undefined);
});

test("a changed test runs on the base commit and shows which tests really test the change", async () => {
  const repo = setup({
    "src/price.mjs": "export const v = 1;\n",
    "src/old/tax.mjs": "export const v = 7;\n",
    "test/price.test.mjs": assertTest("price.mjs", 1),
    "factory/autonomy.yaml": 'zones:\n  - name: old\n    paths: ["src/old/**"]\n    legacy: true\n',
  });
  repo.change({
    "src/price.mjs": "export const v = 2;\n",
    "src/fresh.mjs": "export const v = 3;\n",
    "test/price.test.mjs": assertTest("price.mjs", 2),
    "test/fresh.test.mjs": assertTest("fresh.mjs", 3),
    "test/same.test.mjs": assertTest("price.mjs", 2).replace("assert.equal(v, 2)", "assert.ok(true)"),
    "test/tax.test.mjs": assertTest("old/tax.mjs", 7),
  });
  const result = await redGreen({
    repo: repo.dir,
    worktrees: ".factory/worktrees",
    worktree: repo.tree,
    base: repo.base,
    commit: "c".repeat(40),
    checks: CHECKS,
  });
  const kinds = Object.fromEntries(result.tests.map((t) => [t.file, `${t.base} ${t.kind}${t.legacy ? " legacy" : ""}`]));
  assert.deepEqual(kinds, {
    "test/price.test.mjs": "fail red-green",
    "test/fresh.test.mjs": "fail red-weak",
    "test/same.test.mjs": "pass always-green",
    "test/tax.test.mjs": "pass pins legacy",
  });
  assert.equal(result.error, undefined);
  assert.deepEqual(readdirSync(join(repo.dir, ".factory/worktrees")), ["thread"]);
  const saved = saveRedGreen(repo.dir, result);
  assert.equal(JSON.parse(readFileSync(saved, "utf8")).tests.length, 4);
});

test("no changed tests means nothing to run, and no related command is an error", async () => {
  const repo = setup({ "src/a.mjs": "export const v = 1;\n", "test/a.test.mjs": assertTest("a.mjs", 1) });
  const job = { repo: repo.dir, worktrees: ".factory/worktrees", worktree: repo.tree, base: repo.base, commit: "d".repeat(40) };
  assert.deepEqual((await redGreen({ ...job, checks: CHECKS })).tests, []);
  repo.change({ "test/a.test.mjs": assertTest("a.mjs", 1) + "\n" });
  const none = await redGreen({ ...job, checks: [{ name: "lint", run: "true" }] });
  assert.match(none.error ?? "", /related command with \{files\}/);
  assert.equal(existsSync(join(repo.dir, ".factory/results")), false);
});
