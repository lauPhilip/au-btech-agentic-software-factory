// Tests for the health check in src/checks/health.ts: each entry in factory/health/exceptions.yaml names one finding, with a reason,
// evidence, an owner and a review date that has not passed. Wildcards and repeats are refused. This repo passes. Also the tool output
// parsers and the ratchet in src/health/findings.ts: new findings fail, old ones are listed, and the baseline only shrinks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkException, findingKey, readExceptions, readHealthCheck } from "../src/checks/health.ts";
import { nextBaseline, parseKnip, parseLines, ratchet } from "../src/health/findings.ts";
import { keepLines, RECIPES, toolsFor, writeTools } from "../src/health/recipes.ts";

const good = {
  tool: "knip",
  file: "package.json",
  name: "axe-core",
  reason: "Loaded by path, not imported",
  evidence: "src/a11y.ts",
  owner: "@a",
  review_by: "2027-06-15",
};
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
    assert.deepEqual(
      twice.violations.map((v) => `${v.sha} ${v.rule}`),
      ["factory/health/exceptions.yaml #2 health-twice"],
    );
    write("exceptions: nope\n");
    assert.equal(readHealthCheck(root)[0].rule, "health-yaml");
    write("exceptions: [\n");
    assert.equal(readHealthCheck(root)[0].rule, "health-yaml");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Knip JSON and Vulture or dotnet lines become findings, but not a connector file the Wizard runs", () => {
  const knip = JSON.stringify({
    issues: [
      { file: "src/a.ts", exports: [{ name: "x" }], types: [{ name: "T" }], unlisted: [{ name: "u" }], files: [] },
      { file: "src/b.ts", files: [{ name: "src/b.ts" }], classMembers: { C: [{ name: "m" }] } },
      { file: "integrations/crm/src/server.mts", files: [{ name: "integrations/crm/src/server.mts" }] },
      { file: "integrations/crm/src/tools.mts", files: [], exports: [{ name: "old" }] },
    ],
  });
  assert.deepEqual(parseKnip(knip).map(findingKey), [
    "knip:src/a.ts:x",
    "knip:src/a.ts:T",
    "knip:src/b.ts:src/b.ts",
    "knip:src/b.ts:m",
    "knip:integrations/crm/src/tools.mts:old",
  ]);
  const lines = "src/app.py:12: unused function 'old' (60% confidence)\r\n.\\Web\\Home.cs(40,17): warning IDE0051: Private member 'Home.Gone' is unused\nnoise";
  assert.deepEqual(parseLines(lines, "x").map(findingKey), ["x:src/app.py:old", "x:Web/Home.cs:Home.Gone"]);
});

test("the ratchet fails new findings, lists old ones and only shrinks the baseline", () => {
  const f = (name: string) => ({ tool: "knip", file: "src/a.ts", name });
  const first = ratchet([f("a"), f("b"), f("axe-core")], [{ ...good, file: "src/a.ts", name: "axe-core" }], undefined);
  assert.deepEqual(
    first.fresh.map((x) => x.name),
    ["a", "b"],
  );
  const base = nextBaseline(first, undefined);
  assert.deepEqual(base, ["knip:src/a.ts:a", "knip:src/a.ts:b"]);
  const later = ratchet([f("b"), f("c")], [good], base);
  assert.deepEqual(
    later.fresh.map((x) => x.name),
    ["c"],
  );
  assert.deepEqual(
    later.old.map((x) => x.name),
    ["b"],
  );
  assert.deepEqual(later.fixed, ["knip:src/a.ts:a"]);
  assert.deepEqual(later.stale.map(findingKey), ["knip:package.json:axe-core"]);
  assert.deepEqual(nextBaseline(later, base), ["knip:src/a.ts:b"]);
});

test("factory init picks dead-code tools by what is in the repo, and a match keeps only those lines", () => {
  const root = mkdtempSync(join(tmpdir(), "recipes-"));
  try {
    assert.deepEqual(toolsFor(root), []);
    assert.equal(writeTools(root), undefined);
    for (const f of ["package.json", "pyproject.toml", "Shop.sln"]) writeFileSync(join(root, f), "");
    assert.deepEqual(
      toolsFor(root).map((t) => t.name),
      ["knip", "vulture", "dotnet"],
    );
    assert.equal(writeTools(root), "factory/health/tools.yaml");
    assert.equal(writeTools(root), undefined);
    const log = "Web/Home.cs(4,5): warning IDE0051: Private member 'Home.Gone' is unused\nWeb/A.cs(1,1): warning CS8618: Non-nullable 'Name'";
    assert.deepEqual(parseLines(keepLines(log, RECIPES.dotnet.match), "dotnet").map(findingKey), ["dotnet:Web/Home.cs:Home.Gone"]);
    assert.equal(keepLines(log), log);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
