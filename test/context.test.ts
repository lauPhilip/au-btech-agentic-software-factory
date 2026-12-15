// Project context for the lead (src/context.ts): items are read from the project folder and context_files, and the check names files that are
// missing, outside the repo or in a closed zone, and context that breaks the 8 KB per file or 24 KB in all caps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contextProblems, readContextItems } from "../src/context.ts";
import { readProjectChecks } from "../src/checks/projects.ts";

function repo(): string {
  const ctx = mkdtempSync(join(tmpdir(), "context-"));
  mkdirSync(join(ctx, "factory/projects/p/notes"), { recursive: true });
  mkdirSync(join(ctx, "rules"));
  writeFileSync(join(ctx, "factory/autonomy.yaml"), "zones:\n  - name: secrets\n    paths: ['**/secrets/**']\n    closed: true\n");
  writeFileSync(join(ctx, "factory/projects/p/context.md"), "Brief");
  writeFileSync(join(ctx, "factory/projects/p/notes/a.md"), "Note");
  return ctx;
}

test("context items: brief, notes and context files, each with its size; missing files are left out", () => {
  const ctx = repo();
  writeFileSync(join(ctx, "rules/code.md"), "Rule");
  assert.deepEqual(
    readContextItems(ctx, "p", ["rules/code.md", "nope.md"]).map((i) => `${i.kind} ${i.name} ${i.size}`),
    ["brief context.md 5", "note notes/a.md 4", "file rules/code.md 4"],
  );
});

test("context check: missing, outside and closed files, and the per file and total caps", () => {
  const ctx = repo();
  writeFileSync(join(ctx, "rules/code.md"), "x".repeat(9000));
  const problems = contextProblems(ctx, "p", ["rules/code.md", "nope.md", "../x.md", "a/secrets/k.md"]);
  assert.deepEqual(
    problems.map((p) => p.rule),
    ["project-context-file", "project-context-file", "project-context-file", "project-context-size"],
  );
  assert.deepEqual(
    problems.map((p) => p.detail),
    ["nope.md does not exist", "../x.md is outside the repo", "a/secrets/k.md is in a closed zone", "rules/code.md is 8.8 KB; keep each file under 8 KB"],
  );
  for (const f of ["code", "big", "more"]) writeFileSync(join(ctx, `rules/${f}.md`), "x".repeat(8192));
  assert.deepEqual(contextProblems(ctx, "p", ["rules/code.md", "rules/big.md"]), []);
  assert.deepEqual(
    contextProblems(ctx, "p", ["rules/code.md", "rules/big.md", "rules/more.md"]).map((p) => p.detail),
    ["the context is 24.0 KB; keep it under 24 KB in all"],
  );
});

test("the factory's own project passes the context check", () => {
  assert.deepEqual(readProjectChecks(), []);
});
