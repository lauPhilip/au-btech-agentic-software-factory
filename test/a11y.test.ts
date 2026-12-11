// Tests for the accessibility check in src/a11y.ts and `factory a11y`: axe results become check lines, and only violations at or above
// the chosen impact fail.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { a11yViolations, readImpact } from "../src/a11y.ts";

const RESULTS = [
  { url: "http://localhost:3000/", violations: [{ id: "color-contrast", impact: "serious", help: "Enough contrast", nodes: [{ target: [".price"] }, { target: [".tag"] }] }] },
  { url: "http://localhost:3000/cart", violations: [{ id: "region", impact: "moderate", help: "Content in landmarks", nodes: [{ target: ["main"] }] }] },
];

test("serious and critical violations fail by default, and --min lowers or raises the bar", () => {
  assert.deepEqual(a11yViolations(RESULTS), [{ sha: "http://localhost:3000/", rule: "a11y-color-contrast", detail: "serious on 2 element(s), first .price: Enough contrast" }]);
  assert.equal(a11yViolations(RESULTS, "moderate").length, 2);
  assert.equal(a11yViolations(RESULTS, "critical").length, 0);
  assert.equal(readImpact(undefined), "serious");
  assert.throws(() => readImpact("loud"), /--min is one of/);
});

test("factory a11y reads a saved axe report and exits 1 on violations", () => {
  const dir = mkdtempSync(join(tmpdir(), "factory-a11y-"));
  writeFileSync(join(dir, "axe.json"), JSON.stringify(RESULTS));
  const cli = resolve(import.meta.dirname, "../src/cli.ts");
  const run = (...args: string[]) => spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), cli, "a11y", join(dir, "axe.json"), ...args], { cwd: dir, encoding: "utf8" });
  const failed = run();
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /✗ a11y: 1 violation\(s\)\n.*\[a11y-color-contrast\] serious on 2 element/);
  const passed = run("--min", "critical");
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /✓ a11y: no violations/);
});
