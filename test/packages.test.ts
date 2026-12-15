// Tests for agent packages in the Wizard's own folder: a pinned npx agent starts with node once installed, and a locked one installs with
// `npm ci`, which refuses a package whose hash does not match factory/agents.lock.json. Moved out of test/agents.test.ts, which is near the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { direct, install, pinnedPackage, readLocks } from "../wizard/server/packages.ts";

test("a pinned npx agent starts with node from the Wizard's folder once installed, and through npx until then", () => {
  const dir = mkdtempSync(join(tmpdir(), "packages-"));
  const agent = { command: "npx", args: ["-y", "@acme/agent-acp@1.2.3", "--acp"], env: { A: "1" } };
  assert.deepEqual(pinnedPackage(agent), { spec: "@acme/agent-acp@1.2.3", name: "@acme/agent-acp", rest: ["--acp"] });
  assert.equal(pinnedPackage({ command: "npx", args: ["-y", "agent@latest"] }), undefined);
  assert.equal(pinnedPackage({ command: "node", args: ["agent.js"] }), undefined);
  const later: unknown[] = [];
  assert.equal(direct(agent, dir, (a) => later.push(a)), agent);
  assert.deepEqual(later, [agent]);
  const root = join(dir, "_acme_agent-acp_1.2.3", "node_modules", "@acme", "agent-acp");
  mkdirSync(join(root, "dist"), { recursive: true });
  writeFileSync(join(root, "dist/index.js"), "");
  writeFileSync(join(root, "package.json"), JSON.stringify({ version: "1.2.2", bin: { "agent-acp": "dist/index.js" } }));
  assert.equal(direct(agent, dir), agent, "another version installed is not used");
  writeFileSync(join(root, "package.json"), JSON.stringify({ version: "1.2.3", bin: { "agent-acp": "dist/index.js" } }));
  assert.deepEqual(direct(agent, dir), { command: "node", args: [join(root, "dist/index.js"), "--acp"], env: { A: "1" } });
  rmSync(dir, { recursive: true, force: true });
});

test("a locked agent installs with npm ci into a folder named after its lock, and a wrong hash installs nothing", async () => {
  const dir = mkdtempSync(join(tmpdir(), "packages-"));
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "src/package.json"), JSON.stringify({ name: "tiny-acp", version: "1.0.0", bin: { "tiny-acp": "index.js" } }));
  writeFileSync(join(dir, "src/index.js"), "");
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const packed = execFileSync(npm, ["pack", "--silent", "--pack-destination", dir], { cwd: join(dir, "src"), encoding: "utf8", shell: process.platform === "win32" });
  const tgz = join(dir, packed.trim().split("\n").pop()!);
  const hash = `sha512-${createHash("sha512").update(readFileSync(tgz)).digest("base64")}`;
  const lock = (integrity: string) => ({ "tiny-acp@1.0.0": { lockfileVersion: 3, requires: true, packages: { "": { dependencies: { "tiny-acp": "1.0.0" } }, "node_modules/tiny-acp": { version: "1.0.0", resolved: `file:${tgz}`, integrity } } } });
  const agent = { command: "npx", args: ["-y", "tiny-acp@1.0.0"] };
  const wrong = `sha512-${createHash("sha512").update("other").digest("base64")}`;
  assert.deepEqual(await install([agent], join(dir, "bad"), lock(wrong)), []);
  assert.equal(direct(agent, join(dir, "bad"), () => {}, lock(wrong)).command, "npx");
  assert.deepEqual(await install([agent], join(dir, "good"), lock(hash)), ["tiny-acp@1.0.0"]);
  const started = direct(agent, join(dir, "good"), () => {}, lock(hash));
  assert.equal(started.command, "node");
  assert.match(started.args[0], /tiny-acp_1\.0\.0_[0-9a-f]{12}[\\/]node_modules/);
  assert.equal(direct(agent, join(dir, "good")).command, "npx", "an unlocked start does not use the locked folder");
  rmSync(dir, { recursive: true, force: true });
});

test("the template's agents.lock.json locks every pinned agent in factory/wizard.yaml", () => {
  const locks = readLocks(join(import.meta.dirname, ".."));
  const pins = readFileSync(join(import.meta.dirname, "../factory/wizard.yaml"), "utf8").match(/"(@?[^"\s]+@\d+\.\d+\.\d+[^"]*)"/g)!.map((s) => s.slice(1, -1));
  for (const spec of pins) assert.ok(pinnedPackage({ command: "npx", args: ["-y", spec] }, locks)?.lock, spec);
});
