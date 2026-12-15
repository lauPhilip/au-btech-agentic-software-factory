// Makes factory/agents.lock.json: an npm lockfile, with a hash for every package, for each pinned npx agent in factory/wizard.yaml.
// The Wizard installs a locked agent with `npm ci`, which refuses a package whose hash does not match. Run it after you change a pin:
// `npx tsx wizard/agents-lock.ts [repo]`, then commit the lock file.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { readConfig } from "./server/config.ts";
import { LOCKS, pinnedPackage, type Locks } from "./server/packages.ts";

const repo = resolve(process.argv[2] ?? ".");
const specs = [...new Set(Object.values(readConfig(repo).agents.profiles).map((a) => pinnedPackage(a)?.spec).filter((s): s is string => Boolean(s)))].sort();
const locks: Locks = {};
for (const spec of specs) {
  const dir = mkdtempSync(join(tmpdir(), "agent-lock-"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ private: true }));
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  execFileSync(npm, ["install", "--package-lock-only", "--save-exact", "--ignore-scripts", "--no-audit", "--no-fund", spec], { cwd: dir, stdio: "inherit", shell: process.platform === "win32" });
  const lock = JSON.parse(readFileSync(join(dir, "package-lock.json"), "utf8"));
  delete lock.name;
  delete lock.packages[""].name;
  locks[spec] = lock;
  rmSync(dir, { recursive: true, force: true });
  console.log(`locked ${spec}`);
}
writeFileSync(join(repo, LOCKS), `${JSON.stringify(locks, null, 2)}\n`);
