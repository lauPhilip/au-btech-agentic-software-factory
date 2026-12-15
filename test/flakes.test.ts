// Unit tests for the flaky test report (test/bench/flakes.ts): test names from node:test output in a GitHub job log, which commits went
// green, and the table that counts failures, flaky ones and branches per test. The gh calls are not tested here; npm run flakes uses them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { failedTests, flakeTable, formatFlakes, type Run } from "./bench/flakes.ts";

const run = (id: number, sha: string, branch: string, conclusion: string | null, at = `2026-12-1${id}T10:00:00Z`): Run => ({
  id,
  sha,
  branch,
  attempt: 1,
  conclusion,
  at,
});

test("failed test names come from not ok lines, with GitHub's time stamps and skip notes removed, once each", () => {
  const log = [
    "2026-12-15T21:00:00.1Z ok 1 - fine",
    "2026-12-15T21:00:01.2Z not ok 2 - a quiet agent gets a note # TODO later",
    "2026-12-15T21:00:01.3Z   not ok 3 - nested step",
    "2026-12-15T21:00:02.0Z not ok 2 - a quiet agent gets a note",
    "# fail 2",
  ].join("\n");
  assert.deepEqual(failedTests(log), ["a quiet agent gets a note", "nested step"]);
  assert.deepEqual(failedTests("ok 1 - all good\n# pass 1"), []);
});

test("a failure on a commit that later went green counts as flaky, and failures on many branches rank high", () => {
  const runs = [
    run(1, "a", "x", "failure"),
    run(2, "a", "x", "success"),
    run(3, "b", "y", "failure"),
    run(4, "c", "z", "failure"),
    run(5, "d", "w", "failure"),
  ];
  const rows = flakeTable(
    [
      { test: "real bug", job: "checks", run: runs[4] },
      { test: "real bug", job: "checks", run: runs[4] },
      { test: "two branches", job: "windows", run: runs[2] },
      { test: "two branches", job: "features", run: runs[3] },
      { test: "rerun went green", job: "windows", run: runs[0] },
    ],
    runs,
  );
  assert.deepEqual(
    rows.map((r) => [r.test, r.flaky, r.branches, r.failed, r.jobs.join(",")]),
    [
      ["rerun went green", 1, 1, 1, "windows"],
      ["two branches", 0, 2, 2, "windows,features"],
      ["real bug", 0, 1, 2, "checks"],
    ],
  );
  assert.equal(rows[1].last, "2026-12-14T10:00:00Z");
  const text = formatFlakes(rows, 5);
  assert.match(text, /^Failed tests in the last 5 CI runs\./);
  assert.match(text.split("\n")[2], /^\s+1\s+1\s+1\s+2026-12-11\s+windows\s+rerun went green$/);
  assert.equal(formatFlakes([], 9), "No failed tests in the last 9 CI runs.");
});
