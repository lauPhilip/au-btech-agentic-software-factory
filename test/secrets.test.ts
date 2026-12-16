// Tests for the secret scan in src/security/secrets.ts: the patch parser keeps each added line with its line number, findings point back to
// the commit, file and line, and `factory secrets` fails on a token in any commit of the range, even one a later commit removes. The fake
// tokens are built at run time, so this file has none for the scan to find. The CLI tests run the pinned secretlint through npx.
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { parsePatch, toViolations, type Added } from "../src/security/secrets.ts";
import { DEFAULTS, readSecurity, skipped } from "../src/security/config.ts";
import { factory, repo, ROOT, TRAILER } from "./cli-repo.ts";

const token = () => ["ghp", "_", "wWPw5k4aXcaT4fNP0UcnZwJUVFk6LO0pINUx"].join("");
const PATCH = [
  "\0aaa1111",
  "diff --git a/src/a.ts b/src/a.ts",
  "--- a/src/a.ts",
  "+++ b/src/a.ts",
  "@@ -3,0 +4,2 @@ export",
  "+const one = 1;",
  "++++ not a header",
  "@@ -9 +11 @@",
  "-old",
  "+new",
  "diff --git a/logo.png b/logo.png",
  "Binary files /dev/null and b/logo.png differ",
  "\0bbb2222",
  "diff --git a/.env b/.env",
  "new file mode 100644",
  "--- /dev/null",
  "+++ b/.env",
  "@@ -0,0 +1 @@",
  "+KEY=x",
  "\\ No newline at end of file",
].join("\n");

test("the patch parser keeps each added line with its line number, per commit and file", () => {
  assert.deepEqual(parsePatch(PATCH), [
    { commit: "aaa1111", file: "src/a.ts", lines: [4, 5, 11], text: ["const one = 1;", "+++ not a header", "new"] },
    { commit: "bbb2222", file: ".env", lines: [1], text: ["KEY=x"] },
  ]);
});

test("a finding points back to the commit, file and line", () => {
  const added: Added = { commit: "c0ffee1234", file: "src/a.ts", lines: [4, 9], text: ["a", "b"] };
  const files = new Map([[resolve("tmp/0/a.ts"), added]]);
  const reports = [{ filePath: "tmp/0/a.ts", messages: [{ message: "found GitHub Token: ****", loc: { start: { line: 2 } } }] }];
  assert.deepEqual(toViolations(reports, files), [{ sha: "c0ffee1234", rule: "secret", detail: "src/a.ts:9 found GitHub Token: ****" }]);
  assert.deepEqual(toViolations([{ filePath: "other", messages: [{ message: "x" }] }], files), []);
});

test("the settings file is optional, and skip takes files and folders", () => {
  assert.deepEqual(readSecurity("/no/such/repo"), DEFAULTS);
  assert.equal(readSecurity(ROOT).secrets.tool, DEFAULTS.secrets.tool);
  assert.ok(skipped("test/fixtures/key.pem", ["test/fixtures/"]));
  assert.ok(skipped("a.env", ["a.env"]));
  assert.ok(!skipped("src/a.env", ["a.env", "test/"]));
});

test("factory secrets fails on a token in any commit of the range, even one removed later", { timeout: 120_000 }, () => {
  const { dir, commit } = repo();
  commit(`(add): clean${TRAILER}`, { "src/ok.ts": "export const ok = 1;\n" });
  const clean = factory(dir, "secrets", "HEAD~1..HEAD");
  assert.equal(clean.code, 0, clean.err);
  commit(`(add): config${TRAILER}`, { "src/config.ts": `export const config = {\n  name: "demo",\n  token: "${token()}",\n};\n` });
  commit(`(fix): drop the token${TRAILER}`, { "src/config.ts": 'export const config = { name: "demo" };\n' });
  const run = factory(dir, "secrets", "HEAD~2..HEAD");
  assert.equal(run.code, 1, run.err);
  assert.match(run.err, /✗ secrets: 1 violation\(s\)/);
  assert.match(run.err, /\[secret\] src\/config\.ts:3 found GitHub Token/);
  assert.match(run.err, /Rotate each key now/);
  assert.ok(!run.err.includes(token()), "the token is masked");
});

test("factory secrets skips paths from factory/security.yaml and says when the tool is not pinned", { timeout: 120_000 }, () => {
  const { dir, commit } = repo();
  commit(`(add): fixture${TRAILER}`, {
    "factory/security.yaml": "secrets:\n  tool: secretlint@14.1.0\n  skip: [test/fixtures/]\n",
    "test/fixtures/token.txt": `${token()}\n`,
  });
  const skip = factory(dir, "secrets", "HEAD~1..HEAD");
  assert.equal(skip.code, 0, skip.err);
  commit(`(chore): unpinned${TRAILER}`, { "factory/security.yaml": "secrets:\n  tool: secretlint\n" });
  const run = factory(dir, "secrets", "HEAD~1..HEAD");
  assert.equal(run.code, 2);
  assert.match(run.err, /must be a pinned package like secretlint@14\.1\.0/);
});
