// Tests for the Windows installer config (electron-builder.yml): per-user install with no admin prompt, the Twin stacks icon,
// the entry point the Wizard build writes, and only the built app in the package, with its packages bundled into the scripts so no node_modules ship. A new file because test/wizard.test.ts and test/checks.test.ts are near the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { parse } from "yaml";

interface BuilderConfig {
  appId: string;
  productName: string;
  extraMetadata: { name: string; main: string };
  files: string[];
  win: { target: { target: string }[]; icon: string };
  nsis: { oneClick: boolean; perMachine: boolean; allowElevation: boolean; createStartMenuShortcut: boolean };
}

const config = parse(readFileSync("electron-builder.yml", "utf8")) as BuilderConfig;
const scripts = (JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> }).scripts;

test("the installer is a per-user NSIS setup with a Start menu shortcut and no admin prompt", () => {
  assert.deepEqual([config.productName, config.extraMetadata.name], ["Factory Wizard", "factory-wizard"]);
  assert.deepEqual(config.win.target.map((t) => t.target), ["nsis"]);
  assert.deepEqual([config.nsis.perMachine, config.nsis.allowElevation, config.nsis.createStartMenuShortcut], [false, false, true]);
  assert.ok(existsSync(config.win.icon), config.win.icon);
  assert.match(scripts["wizard:dist"], /electron-builder --publish never/);
});

test("the package starts the built main bundle and holds only the built app, with its packages bundled and no node_modules", () => {
  assert.ok(scripts["wizard:build"].includes(`--outfile=${config.extraMetadata.main}`));
  const included = config.files.filter((f) => !f.startsWith("!"));
  assert.ok(included.every((f) => f === "package.json" || f.startsWith("dist/wizard")), included.join(", "));
  assert.ok(config.files.includes("!node_modules/**"));
  for (const out of ["main.js", "mcp.js", "factory.js"]) {
    const build = scripts["wizard:build"].split(" && ").find((step) => step.includes(`--outfile=dist/wizard/${out}`)) ?? "";
    assert.ok(!build.includes("--packages=external") && build.includes("createRequire"), `${out} bundles its packages`);
  }
});
