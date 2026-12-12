// Tests for the cards check in src/checks/cards.ts: every skill, rule and agent profile names an owner, a status and a review date that
// has not passed, and every skill has evals/evals.json with at least one prompt and its expected behaviour. This repo passes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkCard, checkEvals, readCardsCheck } from "../src/checks/cards.ts";

const rules = (card: Parameters<typeof checkCard>[0], now = "2026-12-11") => checkCard(card, "x", now).map((v) => v.rule);

test("this repository's skills, rules and agents carry cards", () => {
  assert.deepEqual(readCardsCheck(), []);
});

test("a card needs an owner, a known status and a review date that has not passed", () => {
  assert.deepEqual(rules({ owner: "@a", status: "active", review_by: "2027-01-01" }), []);
  assert.deepEqual(rules(undefined), ["card-owner", "card-status", "card-review"]);
  assert.deepEqual(rules({ owner: " ", status: "done", review_by: "soon" }), ["card-owner", "card-status", "card-review"]);
  assert.match(checkCard({ owner: "@a", status: "draft", review_by: "2026-12-01" }, "x", "2026-12-11")[0].detail, /review_by 2026-12-01 has passed/);
  assert.deepEqual(rules({ owner: "@a", status: "retired", review_by: new Date("2027-01-01") }), []);
});

test("a skill needs evals with a query and expected behaviour", () => {
  const good = JSON.stringify([{ query: "Do it", expected_behavior: ["It is done"] }]);
  assert.deepEqual(checkEvals(good, "x"), []);
  for (const bad of [undefined, "{", "[]", JSON.stringify([{ query: "Do it", expected_behavior: [] }])]) assert.equal(checkEvals(bad, "x")[0]?.rule, "card-evals", String(bad));
});

test("factory check cards reads skills, rules and agents from a repo", () => {
  const root = mkdtempSync(join(tmpdir(), "cards-"));
  try {
    mkdirSync(join(root, "skills/s"), { recursive: true });
    writeFileSync(join(root, "skills/s/SKILL.md"), "---\nname: s\ndescription: d\nmetadata:\n  owner: \"@a\"\n  status: active\n  review_by: \"2027-01-01\"\n---\n");
    mkdirSync(join(root, "rules"));
    writeFileSync(join(root, "rules/code.md"), "# Code rules\n");
    writeFileSync(join(root, "rules/README.md"), "# not a rule\n");
    mkdirSync(join(root, "factory"));
    writeFileSync(join(root, "factory/wizard.yaml"), "agents:\n  claude:\n    command: npx\n    card: { owner: \"@a\", status: active, review_by: \"2026-01-01\" }\n");
    const found = readCardsCheck(root, "2026-12-11").map((v) => `${v.sha} ${v.rule}`);
    assert.deepEqual(found, ["skills/s/evals/evals.json card-evals", "rules/code.md card-owner", "rules/code.md card-status", "rules/code.md card-review", "factory/wizard.yaml agents.claude card-review"]);
    assert.deepEqual(readCardsCheck(join(root, "nothing")), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
