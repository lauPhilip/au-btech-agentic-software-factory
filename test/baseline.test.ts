// Tests for the baseline in src/metrics/baseline.ts: merge and squash pull requests in a small git repo are counted in the period they
// were merged in, with lead time from first commit to merge, size in lines and reverts, so a pilot can compare before and since adoption.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { baseline, formatBaseline } from "../src/metrics/baseline.ts";

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "baseline-"));
  const git = (args: string[], when: string, authored = when) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-C", dir, ...args], { env: { ...process.env, GIT_AUTHOR_DATE: authored, GIT_COMMITTER_DATE: when }, stdio: "ignore" });
  const write = (file: string, text: string) => writeFileSync(join(dir, file), text);
  git(["init", "-q", "-b", "main"], "2026-01-01T00:00:00Z");
  write("a.txt", "a\n");
  git(["add", "."], "2026-01-01T00:00:00Z");
  git(["commit", "-qm", "init"], "2026-01-01T00:00:00Z");
  git(["checkout", "-qb", "feature"], "2026-02-01T00:00:00Z");
  write("b.txt", "1\n2\n3\n");
  git(["add", "."], "2026-02-01T00:00:00Z");
  git(["commit", "-qm", "b"], "2026-02-01T00:00:00Z");
  git(["checkout", "-q", "main"], "2026-02-03T00:00:00Z");
  git(["merge", "-q", "--no-ff", "feature", "-m", "Merge pull request #1 from acme/feature"], "2026-02-03T00:00:00Z");
  write("c.txt", "c\n");
  git(["add", "."], "2026-04-10T00:00:00Z");
  git(["commit", "-qm", "Add c (#2)"], "2026-04-10T06:00:00Z", "2026-04-10T00:00:00Z");
  git(["revert", "--no-edit", "HEAD"], "2026-04-11T00:00:00Z");
  return dir;
}

test("the baseline counts pull requests before and since the date, with lead time, size and reverts", () => {
  const dir = repo();
  try {
    const b = baseline(dir, "2026-03-01", 90, Date.parse("2026-05-01T00:00:00Z") / 1000);
    assert.deepEqual([b.before.from, b.before.to, b.after.from, b.after.to], ["2025-12-01", "2026-02-28", "2026-03-01", "2026-04-30"]);
    assert.deepEqual([b.before.merged, b.before.leadTime, b.before.size, b.before.reverts, b.before.revertRate], [1, "48 h", "3 lines", 0, "0%"]);
    assert.deepEqual([b.after.merged, b.after.leadTime, b.after.size, b.after.reverts, b.after.revertRate], [1, "6 h", "1 lines", 1, "100%"]);
    assert.match(formatBaseline(b), /^Median lead time\s+48 h\s+6 h$/m);
    assert.throws(() => baseline(dir, "soon"), /--before needs a date like 2026-09-01/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
