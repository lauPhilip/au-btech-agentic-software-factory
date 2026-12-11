// Unit tests for the company intent check: the shipped factory/intent.yaml passes, a bet must name a goal that exists, a passed review date fails,
// a missing file is fine, and `factory check intent` runs it from the CLI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { checkIntent, readIntentCheck } from "../src/checks/intent.ts";

const schema = JSON.parse(readFileSync(new URL("../factory/intent.schema.json", import.meta.url), "utf8"));
const shipped = parse(readFileSync(new URL("../factory/intent.yaml", import.meta.url), "utf8"));
const intent = (over: Record<string, unknown> = {}) => ({ ...shipped, ...over });

test("the template's own intent passes", () => {
  assert.deepEqual(checkIntent(shipped, schema, "i", "2026-12-11"), []);
});

test("a bet must point at a goal that exists", () => {
  const rules = checkIntent(intent({ bets: [{ name: "b", why: "w", goal: "No such goal" }] }), schema, "i", "2026-12-11").map((v) => v.rule);
  assert.deepEqual(rules, ["intent-goal"]);
});

test("a passed review date fails, so the intent does not go stale", () => {
  const v = checkIntent(intent({ review_by: "2026-01-31" }), schema, "i", "2026-12-11");
  assert.deepEqual(v.map((x) => x.rule), ["intent-review"]);
  assert.match(v[0].detail, /2026-01-31/);
});

test("missing fields and unknown risk levels are schema errors", () => {
  const rules = checkIntent({ version: 1, owner: "@a", risk_appetite: "wild" }, schema, "i", "2026-12-11").map((v) => v.rule);
  assert.ok(rules.length > 1);
  assert.ok(rules.every((r) => r === "intent-schema"));
});

test("a repo without an intent file has nothing to check", () => {
  assert.deepEqual(readIntentCheck("no/such/intent.yaml"), []);
});

test("factory check intent runs from the CLI", () => {
  const out = execFileSync(process.execPath, ["--import", import.meta.resolve("tsx"), "src/cli.ts", "check", "intent"], { encoding: "utf8" });
  assert.match(out, /✓ intent: no violations/);
});
