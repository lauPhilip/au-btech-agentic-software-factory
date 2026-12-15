// Tests for the conventions check in src/checks/conventions.ts: rules from factory/conventions.yaml pick files by path, find a regex in a
// line, an ast-grep code shape or any change to a path; the finding carries the message and the cited doc section; examples test a rule.
// Bad rules are config findings. This repo passes, with its examples.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkConventions, contextOf, readConventions, testConventions, type Convention } from "../src/checks/conventions.ts";

test("this repository's conventions are valid and the Wizard window uses no raw HTML", () => {
  const { rules, violations } = readConventions();
  assert.deepEqual(violations, []);
  assert.deepEqual(testConventions(rules), []);
  const html = { path: "wizard/ui/x.ts", text: "const a = 1;\nel.innerHTML = text;\n" };
  assert.deepEqual(
    checkConventions(rules, [html, { path: "src/x.ts", text: "el.innerHTML = x;\n" }]).map((v) => `${v.sha} ${v.rule}`),
    ["wizard/ui/x.ts:2 wizard/no-inner-html"],
  );
});

test("regex rules flag lines, ast-grep rules flag code shapes, path rules flag any change, findings cite their doc section, and examples test a rule", () => {
  const root = mkdtempSync(join(tmpdir(), "conventions-"));
  try {
    writeFileSync(join(root, "doc.md"), "# Doc\n\n## Errors\n\nServices raise domain exceptions.\nThe API layer maps them.\n\n## Other\n\nNo.\n");
    assert.equal(contextOf(root, "@doc.md#errors"), "Services raise domain exceptions. The API layer maps them.");
    assert.equal(contextOf(root, "missing.md#x"), "");
    const rules: Convention[] = [
      {
        id: "no-http",
        files: "^app/services/",
        detect: { regex: { pattern: "raise\\s+HTTPException\\(" } },
        message: "Raise a domain exception.",
        context: ["@doc.md#errors"],
      },
      { id: "generated", files: "^gen/", detect: { path: {} }, message: "Change the generator, not its output." },
    ];
    const found = checkConventions(
      rules,
      [
        { path: "app/services/u.py", text: "x\n  raise HTTPException(404)\n" },
        { path: "app/api/u.py", text: "raise HTTPException(404)\n" },
        { path: "gen/client.ts" },
      ],
      root,
    );
    assert.deepEqual(
      found.map((v) => `${v.sha} ${v.rule}`),
      ["app/services/u.py:2 no-http", "gen/client.ts generated"],
    );
    assert.equal(found[0].detail, "Raise a domain exception. See doc.md#errors: Services raise domain exceptions. The API layer maps them.");
    const empty: Convention = {
      id: "empty-catch",
      files: "\\.ts$",
      detect: { "ast-grep": { pattern: "try { $$$ } catch ($E) {}", lang: "typescript" } },
      message: "Handle it.",
    };
    writeFileSync(join(root, "a.ts"), "try {\n  run();\n} catch (e) {}\ntry { run(); } catch (e) { log(e); }\n");
    assert.deepEqual(
      checkConventions([empty], [{ path: "a.ts", text: "" }, { path: "gone.ts" }], root).map((v) => `${v.sha} ${v.rule}`),
      ["a.ts:1 empty-catch"],
    );
    const examples = [
      { file: "x.ts", bad: "try { run(); } catch (e) {}" },
      { file: "x.ts", good: "try { run(); } catch (e) {}" },
      { file: "x.ts", bad: "run();" },
    ];
    assert.deepEqual(
      testConventions([{ ...empty, examples }]).map((v) => `${v.sha} ${v.detail}`),
      ["empty-catch example 2 the good example in x.ts is flagged", "empty-catch example 3 the bad example in x.ts is not flagged"],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a rule without an id, message, detector or with a bad regex is a config finding", () => {
  const root = mkdtempSync(join(tmpdir(), "conventions-"));
  try {
    assert.deepEqual(readConventions(root), { rules: [], violations: [] });
    mkdirSync(join(root, "factory"));
    const write = (text: string) => writeFileSync(join(root, "factory/conventions.yaml"), text);
    write("rules:\n  - { files: '(' }\n  - { id: ok, detect: { path: {} }, message: m }\n");
    const { rules, violations } = readConventions(root);
    assert.deepEqual(
      rules.map((r) => [r.id, r.files]),
      [["ok", ".*"]],
    );
    assert.deepEqual(
      violations.map((v) => v.detail),
      ["add an id", "add a message", "detect needs regex, path or ast-grep", "( is not a valid regex"],
    );
    write("rules: nope\n");
    assert.equal(readConventions(root).violations[0].detail, "rules is a list");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
