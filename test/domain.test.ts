// Tests for the domain check in src/checks/domain.ts: each topic in domain/ has rules.md with an owner and examples.md with one table of
// Case | Input | Expected | Kind. The example topic in this repo passes, and the rows parse for the Propose and Verify stations.
// The Verify prompt lists the examples of each topic that the task names, by folder or by the topic in rules.md.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkTopic, parseExamples, readDomain, readDomainCheck } from "../src/checks/domain.ts";
import { examplesText, matchingExamples } from "../wizard/server/domain.ts";
import { verifyPrompt } from "../wizard/server/verify.ts";

const RULES = "---\nowner: \"@expert\"\n---\n\n# Topic\n";
const table = (...rows: string[]) => ["| Case | Input | Expected | Kind |", "| --- | --- | --- | --- |", ...rows].join("\n");
const rules = (examples: string, r: string | undefined = RULES) => checkTopic("t", r, examples).map((v) => v.rule);

test("the domain topics in this repository pass the check and parse", () => {
  assert.deepEqual(readDomainCheck(), []);
  const refunds = readDomain().find((t) => t.topic === "refunds");
  const examples = parseExamples(refunds?.examples ?? "");
  assert.equal(examples.length, 5);
  assert.deepEqual(examples.at(-1), { case: "other account", input: "Customer asks for the refund to another bank account", expected: "Refused", kind: "never" });
  assert.deepEqual(readDomainCheck("no-such-folder"), []);
});

test("a topic needs both files and an owner", () => {
  assert.deepEqual(checkTopic("t", undefined, undefined).map((v) => v.rule), ["domain-files", "domain-files"]);
  assert.deepEqual(rules(table("| a | b | c | good |"), "# No front matter\n"), ["domain-owner"]);
  assert.deepEqual(rules(table("| a | b | c | good |")), []);
});

test("the examples table needs the four columns, filled rows, a known kind and unique cases", () => {
  assert.deepEqual(rules("no table here"), ["domain-table"]);
  assert.deepEqual(rules("| Case | Input | Result |\n| --- | --- | --- |\n| a | b | c |"), ["domain-table"]);
  assert.deepEqual(rules(table()), ["domain-table"]);
  assert.deepEqual(rules(table("| a | b |  | good |")), ["domain-row"]);
  assert.deepEqual(rules(table("| a | b | c | maybe |")), ["domain-kind"]);
  assert.deepEqual(rules(table("| a | b | c | good |", "| a | d | e | Never |")), ["domain-row"]);
});

test("factory check domain reads every topic folder", () => {
  const dir = mkdtempSync(join(tmpdir(), "domain-"));
  try {
    mkdirSync(join(dir, "ok"));
    writeFileSync(join(dir, "ok/rules.md"), RULES);
    writeFileSync(join(dir, "ok/examples.md"), table("| a | b | c | good |"));
    mkdirSync(join(dir, "half"));
    writeFileSync(join(dir, "half/rules.md"), RULES);
    writeFileSync(join(dir, "README.md"), "# not a topic\n");
    assert.deepEqual(readDomainCheck(dir).map((v) => [v.sha.split("/").slice(1).join("/"), v.rule]), [["half/examples.md", "domain-files"]]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the Verify prompt lists the examples of the topics a task names", () => {
  const dir = mkdtempSync(join(tmpdir(), "domain-"));
  try {
    mkdirSync(join(dir, "domain/payouts"), { recursive: true });
    writeFileSync(join(dir, "domain/payouts/rules.md"), "---\nowner: \"@expert\"\ntopic: Supplier payments\n---\n");
    writeFileSync(join(dir, "domain/payouts/examples.md"), table("| big | 1 MEUR | Two approvals | good |"));
    assert.deepEqual(matchingExamples(dir, "Fix rounding in supplier payments").map((t) => t.topic), ["payouts"]);
    assert.deepEqual(matchingExamples(dir, "Tidy PAYOUTS").map((t) => t.examples[0].case), ["big"]);
    assert.deepEqual(matchingExamples(dir, "Fix the login page"), []);
    assert.equal(examplesText([]), "");
    const task = { base: "main", commit: "abcdef1234", task: "Fix supplier payments", proposals: [] };
    assert.match(verifyPrompt(dir, task), /Domain examples that apply[\s\S]*^- payouts\/big \(good\): 1 MEUR -> Two approvals$/m);
    assert.doesNotMatch(verifyPrompt(dir, { ...task, task: "Fix the login page" }), /Domain examples/);
    assert.match(verifyPrompt(process.cwd(), { ...task, task: "Refunds over 30 days" }), /^- refunds\/other account \(never\)/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
