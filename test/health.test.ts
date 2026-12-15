// Tests for the health check in src/checks/health.ts: each entry in factory/health/exceptions.yaml names one finding, with a reason,
// evidence, an owner and a review date that has not passed. Wildcards and repeats are refused. This repo passes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkException, findingKey, readExceptions, readHealthCheck } from "../src/checks/health.ts";

const good = { tool: "knip", file: "package.json", name: "axe-core", reason: "Loaded by path, not imported", evidence: "src/a11y.ts", owner: "@a", review_by: "2027-06-15" };
const rules = (entry: Record<string, unknown>) => checkException(entry, "x", "2026-12-15").map((v) => v.rule);

test("this repository's exceptions file passes", () => {
  assert.deepEqual(readHealthCheck(), []);
});

test("an exception names one finding with a reason, evidence, owner and review date", () => {
  assert.deepEqual(rules(good), []);
  assert.deepEqual(rules({ ...good, review_by: new Date("2027-01-01") }), []);
  assert.deepEqual(rules({}), ["health-field", "health-field", "health-field", "health-field", "health-field", "health-reason", "health-review"]);
  assert.deepEqual(rules({ ...good, file: "src/**", name: "*" }), ["health-wildcard", "health-wildcard"]);
  assert.deepEqual(rules({ ...good, reason: "kept" }), ["health-reason"]);
  assert.match(checkException({ ...good, review_by: "2026-12-01" }, "x", "2026-12-15")[0].detail, /review_by 2026-12-01 has passed/);
  assert.equal(findingKey(good), "knip:package.json:axe-core");
});

test("factory check health reads the exceptions file from a repo", () => {
  const root = mkdtempSync(join(tmpdir(), "health-"));
  try {
    assert.deepEqual(readExceptions(root), { entries: [], violations: [] });
    mkdirSync(join(root, "factory/health"), { recursive: true });
    const write = (text: string) => writeFileSync(join(root, "factory/health/exceptions.yaml"), text);
    write(`exceptions:\n  - ${JSON.stringify(good)}\n  - ${JSON.stringify(good)}\n`);
    const twice = readExceptions(root);
    assert.equal(twice.entries.length, 2);
    assert.deepEqual(twice.violations.map((v) => `${v.sha} ${v.rule}`), ["factory/health/exceptions.yaml #2 health-twice"]);
    write("exceptions: nope\n");
    assert.equal(readHealthCheck(root)[0].rule, "health-yaml");
    write("exceptions: [\n");
    assert.equal(readHealthCheck(root)[0].rule, "health-yaml");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
