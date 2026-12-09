// Tests for the commit check in src/checks/commits.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkCommit, checkCommits } from "../src/checks/commits.ts";

const trailer = "\n\nCo-authored-by: Lau <92298088+lauPhilip@users.noreply.github.com>";
const ok = { sha: "a".repeat(40), message: `(add): new check${trailer}`, files: ["a.ts", "b.ts"] };

test("a commit that follows every rule passes", () => {
  assert.deepEqual(checkCommit(ok), []);
  assert.deepEqual(checkCommit({ ...ok, files: ["a", "b", "c"] }), []);
});

test("too few or too many files are flagged", () => {
  assert.deepEqual(checkCommit({ ...ok, files: ["a"] }).map((v) => v.rule), ["files-per-commit"]);
  assert.deepEqual(checkCommit({ ...ok, files: ["a", "b", "c", "d"] }).map((v) => v.rule), ["files-per-commit"]);
});

test("a missing or unknown tag is flagged", () => {
  for (const subject of ["add new check", "(feat): new check", "(add):no space", "add: new check"]) {
    const rules = checkCommit({ ...ok, message: `${subject}${trailer}` }).map((v) => v.rule);
    assert.deepEqual(rules, ["tag-prefix"], subject);
  }
});

test("a missing co-author trailer is flagged", () => {
  assert.deepEqual(checkCommit({ ...ok, message: "(fix): bug" }).map((v) => v.rule), ["co-author"]);
});

test("violations from several commits are collected", () => {
  const bad = { sha: "b".repeat(40), message: "oops", files: ["a"] };
  assert.equal(checkCommits([ok, bad, ok]).length, 3);
});
