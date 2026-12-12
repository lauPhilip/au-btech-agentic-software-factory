// Feature test for installing the factory CLI the way a company does: pack this repo as npm would from git, install it as a dev dependency
// in a temp repo, and run `npx factory`. A new file because no test installed the package before. Needs the npm registry for the dependencies.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const run = (cmd: string, args: string[], cwd: string) => execFileSync(cmd, args, { cwd, encoding: "utf8", shell: true, stdio: "pipe" });

test("the packed CLI holds only bin/ and src/, installs without Electron, and runs factory check and init", () => {
  const out = mkdtempSync(join(tmpdir(), "factory-pack-"));
  const packed = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", out], ROOT))[0];
  const tops = new Set(packed.files.map((f: { path: string }) => f.path.split("/")[0]));
  assert.deepEqual([...tops].sort(), ["LICENSE", "README.md", "bin", "package.json", "src"]);

  const app = mkdtempSync(join(tmpdir(), "factory-app-"));
  cpSync(join(ROOT, "factory"), join(app, "factory"), { recursive: true });
  writeFileSync(join(app, "package.json"), '{ "name": "shop", "private": true }\n');
  run("git", ["init", "-q"], app);
  run("npm", ["install", "--save-dev", "--no-audit", "--no-fund", join(out, packed.filename)], app);
  const modules = readdirSync(join(app, "node_modules"));
  for (const heavy of ["electron", "monaco-editor", "lit", "vite"]) assert.ok(!modules.includes(heavy), heavy);

  assert.match(run("npx", ["factory", "check", "autonomy"], app), /✓ autonomy: no violations/);
  writeFileSync(join(app, ".copier-answers.yml"), "owner: '@acme'\nstarting_mode: auto\n");
  assert.match(run("npx", ["factory", "init"], app), /✓ init: updated factory\/autonomy.yaml/);
});
