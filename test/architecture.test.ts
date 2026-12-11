// Tests for the architecture rules in .dependency-cruiser.cjs (see rules/architecture.md): this repo passes them, and a small repo
// where the Wizard window imports the server, shipped code imports a test, or two modules import each other fails with the rule's name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { cruise } from "dependency-cruiser";

const config = createRequire(import.meta.url)(resolve(".dependency-cruiser.cjs"));

async function violations(paths: string[], baseDir?: string): Promise<string[]> {
  const options = { validate: true, ruleSet: { forbidden: config.forbidden }, doNotFollow: { path: "node_modules" }, ...(baseDir ? { baseDir } : { tsConfig: { fileName: "tsconfig.json" } }) };
  const result = await cruise(paths, options);
  const output = result.output as { summary: { violations: { rule: { name: string } }[] } };
  return output.summary.violations.map((v) => v.rule.name).sort();
}

test("this repo keeps its architecture rules", async () => {
  assert.deepEqual(await violations(["src", "wizard"]), []);
});

test("a window that imports the server, code that imports a test, and a circle each fail", async () => {
  const dir = mkdtempSync(join(tmpdir(), "arch-"));
  const write = (file: string, text: string) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  };
  try {
    write("wizard/ui/app.js", 'import "../server/hub.js";\n');
    write("wizard/server/hub.js", "export const hub = 1;\n");
    write("src/cli.js", 'import "../test/helper.js";\nimport "./a.js";\n');
    write("test/helper.js", "export const helper = 1;\n");
    write("src/a.js", 'import "./b.js";\n');
    write("src/b.js", 'import "./a.js";\n');
    assert.deepEqual(await violations(["src", "wizard"], dir), ["no-circular", "no-test-code", "ui-not-server"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
