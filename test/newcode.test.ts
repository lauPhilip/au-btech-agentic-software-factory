// Tests for the Verify station's duplicate hunt: wizard/server/newcode.ts lists new and changed functions from a diff (not tests), and
// verify.ts asks for a decision on each duplicate, which comes back as a "duplicate" finding. Not in verify.test.ts, which is at 300 lines.
import { test } from "node:test";
import assert from "node:assert/strict";
import { functionsIn } from "../wizard/server/newcode.ts";
import { duplicateHunt } from "../wizard/server/verify.ts";
import { parseFindings } from "../wizard/server/findings.ts";

test("the duplicate hunt lists new functions from the diff, not tests, and the prompt asks for a decision on each duplicate", () => {
  const diff = [
    "+++ b/src/money.ts",
    "@@ -0,0 +1,6 @@",
    "+export function toCents(x: number): number {",
    "+export const roundUp = async (x: number) => x;",
    "+  if (x) {",
    "+  format(x: number): string {",
    "+  public decimal Total(int a) {",
    "+def to_cents(x):",
    "+++ b/test/money.test.ts",
    "@@ -1 +1,2 @@",
    "+function helper() {}",
  ].join("\n");
  const found = functionsIn(diff).map((f) => `${f.file}:${f.line} ${f.name}`);
  assert.deepEqual(found, ["src/money.ts:1 toCents", "src/money.ts:2 roundUp", "src/money.ts:4 format", "src/money.ts:5 Total", "src/money.ts:6 to_cents"]);
  assert.equal(duplicateHunt([]), "");
  assert.match(duplicateHunt(functionsIn(diff)), /^- src\/money\.ts:1 toCents$[\s\S]*Finding: <major\|info> duplicate[\s\S]*Decision: <reuse\|merge\|keep>/m);
  const [finding] = parseFindings("Finding: major duplicate src/money.ts:1 toCents repeats src/old.ts:cents. Decision: reuse. Evidence: same math");
  assert.deepEqual([finding.category, finding.severity, finding.line], ["duplicate", "major", 1]);
});
