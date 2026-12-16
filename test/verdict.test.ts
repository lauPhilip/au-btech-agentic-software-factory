// Tests for reading a verifier's answer: the verdict is its last verdict line, and Finding lines become findings that convert to SARIF.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseVerdict } from "../wizard/server/verify.ts";
import { parseFindings, toSarif } from "../wizard/server/findings.ts";

test("the verdict is the last verdict line of the verifier's answer", () => {
  assert.equal(parseVerdict("Looks fine.\n\nVerdict: verified"), "verified");
  assert.equal(parseVerdict("**Verdict:** Not verified\n- point 1: no evidence"), "not verified");
  assert.equal(parseVerdict("Verdict: verified\nVerdict: not verifiable"), "not verifiable");
  assert.equal(parseVerdict("I could not decide."), undefined);
});

test("findings are the Finding lines of the verifier's answer, and convert to SARIF", () => {
  const found = parseFindings(
    "Notes.\n- Finding: blocker security src/a.ts:12 Token is logged. Fix: drop the log line\nFinding: info docs README.md Typo in the title\nFinding: huge bug x.ts nope",
  );
  assert.deepEqual(
    found.map((f) => [f.severity, f.category, f.file, f.line, f.message, f.fix]),
    [
      ["blocker", "security", "src/a.ts", 12, "Token is logged.", "drop the log line"],
      ["info", "docs", "README.md", undefined, "Typo in the title", undefined],
    ],
  );
  assert.equal(
    found[0].id,
    parseFindings("Finding: major security src/a.ts:30 Token is logged.")[0].id,
    "the id ignores severity and line, so a moved finding keeps it",
  );
  const result = (toSarif("abc", found) as { runs: { results: Record<string, unknown>[] }[] }).runs[0].results;
  assert.deepEqual(
    result.map((r) => r.level),
    ["error", "note"],
  );
  assert.deepEqual(result[0].locations, [{ physicalLocation: { artifactLocation: { uri: "src/a.ts" }, region: { startLine: 12 } } }]);
});
