// Tests for proof criteria (specs/proof): the numbered list a thread's change must prove, from the issue, proposals and domain examples,
// and the start of Verify outside sessions.ts. A new file because test/verify.test.ts is at the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildCriteria, criteriaText, doneList, threadCriteria, type IssueBody } from "../wizard/server/criteria.ts";
import { verifyPrompt } from "../wizard/server/verify.ts";

function repo(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "criteria-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

test("Done when is read from a heading, a plain label, or not at all", () => {
  assert.deepEqual(doneList("### Done when\n\n- [ ] Login works\n- A test pins it\n\n### Other\n- no"), ["Login works", "A test pins it"]);
  assert.deepEqual(doneList("Part of #1.\n\nDone when:\n- unit tests cover it\n- docs say so\n\n---\nfooter"), ["unit tests cover it", "docs say so"]);
  assert.deepEqual(doneList("**Done when**\n\n1. It is fast\nAfter text"), ["It is fast"]);
  assert.deepEqual(doneList("Just do it"), []);
});

test("criteria are numbered, keep their source, drop repeats, and fall back to the prompt", () => {
  const list = buildCriteria(
    { issue: ["Login works", "login works"], proposal: ["Docs updated"], example: ["Example refunds/a (always): x -> y"] },
    "Fix login",
  );
  assert.deepEqual(
    list.map((c) => `${c.id} ${c.source} ${c.text}`),
    ["C1 issue Login works", "C2 proposal Docs updated", "C3 example Example refunds/a (always): x -> y"],
  );
  assert.deepEqual(buildCriteria({}, "Add a share button\nmore text"), [{ id: "C1", source: "prompt", text: "Add a share button" }]);
});

test("a thread's criteria come from the prompt or the named issue, its proposals and domain examples, and bugs are marked", async () => {
  const dir = repo({
    "specs/x/proposal.md": "# Proposal\n\n## Done when\n\n- The refund page shows the total\n",
    "domain/refunds/rules.md": "# Refunds\n",
    "domain/refunds/examples.md": "| Case | Input | Expected | Kind |\n| --- | --- | --- | --- |\n| late | Refund after 31 days | Refused | never |\n",
  });
  const asked: number[] = [];
  const issue: IssueBody = async (_repo, n) => (asked.push(n), { body: "### Done when\n\n- Late refunds are refused", labels: ["bug"] });
  const c = await threadCriteria(dir, dir, "Work on issue #12: refunds", ["specs/x/proposal.md"], issue);
  assert.deepEqual(asked, [12]);
  assert.equal(c.bug, true);
  assert.deepEqual(
    c.list.map((x) => `${x.id} ${x.source}`),
    ["C1 issue", "C2 proposal", "C3 example"],
  );
  assert.match(c.list[2].text, /refunds\/late \(never\): Refund after 31 days -> Refused/);
  const own = await threadCriteria(dir, dir, "Add export\n\nDone when:\n- CSV downloads", [], async () => assert.fail("no issue named"));
  assert.deepEqual([own.list[0].text, own.bug, own.issue], ["CSV downloads", false, undefined]);
  const offline = await threadCriteria(dir, dir, "Work on #3", [], async () => ({ body: "", labels: [] }));
  assert.deepEqual(
    offline.list.map((x) => x.source),
    ["prompt"],
  );
});

test("the Verify prompt lists the criteria and asks for a proof line each", async () => {
  const dir = repo();
  const criteria = { list: [{ id: "C1", text: "CSV downloads", source: "issue" as const }], bug: true };
  const text = criteriaText(criteria);
  assert.match(text, /^C1: CSV downloads \[issue\]$/m);
  assert.match(text, /fails without the fix/);
  assert.match(text, /^Proof: <C1> test <test file> \| run <command you ran> \| shot <image file> \| gap/m);
  const prompt = verifyPrompt(dir, { base: "a".repeat(40), commit: "b".repeat(40), task: "Add export", proposals: [], criteria });
  assert.ok(prompt.includes(text));
  assert.ok(!verifyPrompt(dir, { base: "a", commit: "b", task: "x", proposals: [] }).includes("Criteria to prove"));
});
