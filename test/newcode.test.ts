// Tests for the Verify station's duplicate hunt: wizard/server/newcode.ts lists new and changed functions from a diff (not tests), and
// verify.ts asks for a decision on each duplicate, which comes back as a "duplicate" finding; a major one holds the draft PR (heldBy). Not in verify.test.ts, which is at 300 lines.
import { test } from "node:test";
import assert from "node:assert/strict";
import { functionsIn } from "../wizard/server/newcode.ts";
import { duplicateHunt } from "../wizard/server/verify.ts";
import { heldBy, parseFindings } from "../wizard/server/findings.ts";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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

test("a major duplicate on the current commit holds the draft PR, unless a reviewed exception keeps it", () => {
  const root = mkdtempSync(join(tmpdir(), "held-"));
  try {
    const findings = parseFindings(
      "Finding: major duplicate src/money.ts:1 toCents repeats src/old.ts:cents. Decision: reuse. Evidence: same math\nFinding: info duplicate src/b.ts:2 keepMe repeats src/c.ts:x. Decision: keep. Evidence: other formats",
    );
    const verdict = { commit: "abc", findings };
    assert.equal(heldBy(root, undefined, "abc"), undefined);
    assert.equal(heldBy(root, verdict, "def"), undefined);
    assert.match(
      heldBy(root, verdict, "abc")!,
      /^Verify found code that already exists: src\/money\.ts:1 toCents repeats src\/old\.ts:cents\. Decision: reuse\. Reuse or merge/,
    );
    mkdirSync(join(root, "factory/health"), { recursive: true });
    const entry = {
      tool: "duplicates",
      file: "src/money.ts",
      name: "toCents",
      reason: "Rounds money in a different way",
      evidence: "src/old.ts:cents",
      owner: "@a",
      review_by: "2099-01-01",
    };
    writeFileSync(join(root, "factory/health/exceptions.yaml"), `exceptions:\n  - ${JSON.stringify(entry)}\n`);
    assert.equal(heldBy(root, verdict, "abc"), undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
