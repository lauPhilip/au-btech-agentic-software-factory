// Tests for the decision check in src/checks/decisions.ts: MADR front matter, ids that match the file name, and typed links that agree.
// A decision on the default agent or model names a replay run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkDecisions, decisionIndex, readDecisionChecks, splitDecision } from "../src/checks/decisions.ts";

const doc = (file: string, meta: string, body = "# Title\n") => splitDecision(`factory/decisions/${file}`, `---\n${meta}\n---\n\n${body}`);
const base = (n: string, extra = "") => `id: ADR-${n}\ntitle: "T"\nstatus: accepted\ndate: 2026-12-10\ndecision-makers: ["@lau"]\n${extra}`;
const rules = (decisions: ReturnType<typeof doc>[]) => checkDecisions(decisions).map((v) => v.rule);

test("the decisions in this repository pass the check", () => {
  assert.deepEqual(readDecisionChecks(), []);
});

test("a decision without front matter or with missing fields is flagged", () => {
  assert.deepEqual(rules([splitDecision("factory/decisions/0001-x.md", "# 0001: x\n")]), ["decision-front-matter"]);
  assert.deepEqual(rules([doc("0001-x.md", 'id: ADR-0001\ntitle: "T"\nstatus: accepted')]), ["decision-front-matter", "decision-front-matter"]);
});

test("id, status and date must be well formed", () => {
  assert.deepEqual(rules([doc("0002-x.md", base("0001"))]), ["decision-id"]);
  assert.deepEqual(rules([doc("0001-x.md", base("0001").replace("accepted", "done"))]), ["decision-status"]);
  assert.deepEqual(rules([doc("0001-x.md", base("0001").replace("2026-12-10", "10/12/2026"))]), ["decision-date"]);
});

test("links must point at decisions that exist and agree", () => {
  assert.deepEqual(rules([doc("0001-x.md", base("0001", "related: [ADR-0009]"))]), ["decision-link"]);
  const old = doc("0001-x.md", base("0001"));
  const next = doc("0002-y.md", base("0002", "supersedes: [ADR-0001]"));
  assert.deepEqual(rules([old, next]), ["decision-link"]);
  const replaced = doc("0001-x.md", base("0001").replace("accepted", "superseded") + "\nsuperseded-by: ADR-0002");
  assert.deepEqual(rules([replaced, next]), []);
  assert.deepEqual(rules([doc("0001-x.md", base("0001").replace("accepted", "superseded"))]), ["decision-link"]);
});

test("a decision on the default agent or model names a replay run", () => {
  const agent = base("0001").replace('title: "T"', 'title: "Make Codex the default agent"');
  assert.deepEqual(rules([doc("0001-x.md", agent)]), ["decision-replay"]);
  assert.deepEqual(rules([doc("0001-x.md", agent, "# Title\n\nEvidence: .factory/replay/2030-01-02-codex.json solved 7 of 10.\n")]), []);
  assert.deepEqual(rules([doc("0001-x.md", base("0001").replace('title: "T"', 'title: "Switch the local model"'))]), ["decision-replay"]);
  assert.deepEqual(rules([doc("0001-x.md", base("0001").replace('title: "T"', 'title: "Run CodeQL on every pull request"'))]), []);
});

test("the index has one record per decision with a hash of its text", () => {
  const [record] = decisionIndex([doc("0001-x.md", base("0001"), "same")]) as Record<string, unknown>[];
  assert.equal(record.id, "ADR-0001");
  assert.equal(record.file, "factory/decisions/0001-x.md");
  assert.equal(String(record.body_sha1).length, 40);
});
