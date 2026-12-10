// Unit tests for the duplicate check in wizard/server/duplicates.ts: which issue a prompt is about, open threads and pull requests that
// already work on it, the thread's own branch left out, and proposals already on the main checkout. Pull requests come from a fake list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findDuplicate, issueOf, mentions, proposalsFor, type OpenPr } from "../wizard/server/duplicates.ts";

const pr = (number: number, title: string, body: string, ref = `feature-${number}`): OpenPr => ({ number, title, body, html_url: `https://github.com/o/r/pull/${number}`, head: { ref } });
const none = async () => [];

test("issueOf finds the first issue number and ignores html entities, urls and words", () => {
  assert.equal(issueOf("Fix the date format\n\nCloses #12"), 12);
  assert.equal(issueOf("(#7) tidy"), 7);
  assert.equal(issueOf("colour &#35; and pull/#9 and abc#3"), undefined);
  assert.equal(mentions("Closes #123", 12), false);
  assert.equal(mentions("Closes #12.", 12), true);
  assert.equal(mentions(null, 12), false);
});

test("a prompt with no issue is never a duplicate", async () => {
  assert.equal(await findDuplicate("Tidy the readme", [{ id: "a", branch: "b", prompt: "Tidy the readme" }], async () => [pr(1, "x", "y")]), undefined);
});

test("an open thread on the same issue comes first, and the thread itself is left out", async () => {
  const threads = [{ id: "t1", branch: "wizard/fix-1", prompt: "Fix the date format\n\nCloses #12" }];
  const dup = await findDuplicate("Date format again #12", threads, none);
  assert.match(dup?.reason ?? "", /thread "Fix the date format" already works on #12 \(branch wizard\/fix-1\)/);
  assert.equal(await findDuplicate("Fix #12", threads, none, { id: "t1", branch: "wizard/fix-1" }), undefined);
});

test("an open pull request that names the issue is reused, unless it is this thread's own branch", async () => {
  const prs = async () => [pr(40, "(fix): dates", "Closes #12"), pr(41, "Other", "Closes #120")];
  const dup = await findDuplicate("Fix #12", [], prs);
  assert.deepEqual(dup && { issue: dup.issue, url: dup.url }, { issue: 12, url: "https://github.com/o/r/pull/40" });
  assert.match(dup?.reason ?? "", /continue on its branch feature-40/);
  assert.equal(await findDuplicate("Fix #12", [], prs, { id: "t", branch: "feature-40" }), undefined);
  assert.equal(await findDuplicate("Fix #13", [], prs), undefined);
});

test("proposalsFor lists proposals on the main checkout that name the issue", () => {
  const repo = mkdtempSync(join(tmpdir(), "dups-"));
  assert.deepEqual(proposalsFor(repo, 12), []);
  for (const [dir, text] of [["dates", "Tracking issue #12."], ["other", "Issue #120."], ["empty", ""]]) {
    mkdirSync(join(repo, "specs", dir), { recursive: true });
    if (text) writeFileSync(join(repo, "specs", dir, "proposal.md"), text);
  }
  assert.deepEqual(proposalsFor(repo, 12), ["specs/dates/proposal.md"]);
});
