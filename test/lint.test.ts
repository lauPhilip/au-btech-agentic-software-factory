// Tests for our ESLint setup in eslint.config.js: the top-comments rule from src/lint/top-comments.ts on its own (RuleTester),
// and the real config run on a file the way the editor and `npm run lint` see it, with a few of the general rules we turned on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { RuleTester } from "eslint";
import tseslint from "typescript-eslint";
import plugin from "../src/lint/top-comments.ts";

RuleTester.describe = (_name: string, fn: () => void) => fn();
RuleTester.it = (_name: string, fn: () => void) => fn();

const lint = (text: string, file = "test/probe.ts") => {
  try {
    execFileSync("npx", ["eslint", "--stdin", "--stdin-filename", file, "-f", "json"], { input: text, encoding: "utf8", shell: process.platform === "win32" });
    return [];
  } catch (err) {
    const out = JSON.parse((err as { stdout: string }).stdout) as { messages: { ruleId: string; line: number }[] }[];
    return out[0].messages.map((m) => `${m.line} ${m.ruleId}`);
  }
};

test("top-comments allows the file header and directives, and flags comments after the first line of code", () => {
  const tester = new RuleTester({ languageOptions: { parser: tseslint.parser } });
  const error = { messageId: "placement" };
  tester.run("top-comments", plugin.rules["top-comments"], {
    valid: [
      "// What this file is for.\n/* More about it. */\nconst a = 1;\n",
      "#!/usr/bin/env node\n// Header.\nconst a = 1;\n",
      "const a = 1;\n// eslint-disable-next-line no-console\nconsole.log(a);\n",
      "// @ts-expect-error old types\nconst a: number = 'x';\n",
      "const a = 1;\n",
    ],
    invalid: [
      { code: "// Header.\nconst a = 1;\n// What b does.\nconst b = a;\n", errors: [error] },
      { code: "const a = 1; // one\n", errors: [error] },
      { code: "function f() {\n  /* inside */\n  return 1;\n}\n", errors: [error] },
      { code: "/** Doc for f. */\nfunction f() {}\n/** Doc for g. */\nfunction g() {}\n", errors: [error] },
    ],
  });
});

test("feature: npm run lint flags a function comment with our rule, loose equality, let that never changes, too many parameters and two imports from one module, and a header comment passes", () => {
  assert.deepEqual(lint("// Header.\nexport const a = 1;\n"), []);
  assert.deepEqual(lint("// Header.\nexport function f(a: number) {\n  let b = a;\n  return b == 1;\n}\n"), ["3 prefer-const", "4 eqeqeq"]);
  assert.deepEqual(lint("// Header.\nexport const a = 1;\n// Says what b is.\nexport const b = a;\n"), ["3 factory/top-comments"]);
  assert.deepEqual(lint("// Header.\nexport const f = (a: 1, b: 1, c: 1, d: 1, e: 1, g: 1) => [a, b, c, d, e, g];\n"), ["2 max-params"]);
  assert.deepEqual(lint('// Header.\nimport { join } from "node:path";\nimport { sep } from "node:path";\nexport const a = join(sep);\n'), [
    "3 no-duplicate-imports",
  ]);
});

test("feature: in src and wizard, lint flags an async function with no await and an unknown value in a template", () => {
  const text = "// Header.\nexport const f = async (): Promise<number> => 1;\nexport const g = (x: unknown) => `${x}`;\n";
  assert.deepEqual(lint(text, "src/format.ts"), ["2 @typescript-eslint/require-await", "3 @typescript-eslint/restrict-template-expressions"]);
});
