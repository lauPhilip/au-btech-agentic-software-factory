// Feature tests for copier.yml: copies this template with the real Copier into a temp repo that already has its own LICENSE, README and
// .gitignore, the way an adopter does, and checks what lands and that `factory init` then fills in the answers. A new file because no existing test runs Copier. Needs uv on the PATH; CI installs it for the Linux and Windows jobs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const COPIER = ["--from", "copier==9.19.1", "copier"];
const TSX = import.meta.resolve("tsx");

function adopterRepo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "factory-copier-"));
  for (const [path, text] of Object.entries(files)) writeFileSync(join(dir, path), text);
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["add", "."], { cwd: dir });
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "init", "--allow-empty"], { cwd: dir });
  return dir;
}

function copy(dir: string, ...data: string[]): void {
  const answers = ["organisation=Acme", "owner=@acme/platform", ...data].flatMap((d) => ["--data", d]);
  execFileSync("uvx", [...COPIER, "copy", "--defaults", "--overwrite", "--quiet", "--vcs-ref", "HEAD", ...answers, ROOT, dir], { stdio: "pipe" });
}

test("copier keeps the adopter's LICENSE, README and .gitignore, even with --overwrite", () => {
  const dir = adopterRepo({ LICENSE: "MIT\n", "README.md": "# Shop\n", ".gitignore": "bin/\n" });
  copy(dir);
  assert.equal(readFileSync(join(dir, "LICENSE"), "utf8"), "MIT\n");
  assert.equal(readFileSync(join(dir, "README.md"), "utf8"), "# Shop\n");
  assert.equal(readFileSync(join(dir, ".gitignore"), "utf8"), "bin/\n");
  assert.ok(existsSync(join(dir, "AGENTS.md")));
});

test("copier leaves out this project's own licence, community files and specs", () => {
  const dir = adopterRepo({});
  copy(dir);
  for (const file of ["LICENSE", "CODE_OF_CONDUCT.md", "CONTRIBUTING.md", "GOVERNANCE.md", "SECURITY.md", "CITATION.cff"]) {
    assert.ok(!existsSync(join(dir, file)), file);
  }
  assert.deepEqual(readdirSync(join(dir, "specs")).sort(), ["README.md", "templates"]);
  assert.ok(existsSync(join(dir, "specs/templates/proposal.md")));
});

test("factory init puts the Copier owner and starting level in CODEOWNERS and the autonomy map", () => {
  const dir = adopterRepo({});
  copy(dir, "starting_level=0");
  execFileSync(process.execPath, ["--import", TSX, join(ROOT, "src/cli.ts"), "init"], { cwd: dir, stdio: "pipe" });
  const owners = readFileSync(join(dir, ".github/CODEOWNERS"), "utf8");
  const map = readFileSync(join(dir, "factory/autonomy.yaml"), "utf8");
  assert.ok(!owners.includes("@lauPhilip") && !map.includes("@lauPhilip"));
  assert.match(owners, /^\*\s+@acme\/platform$/m);
  assert.match(map, /^default_level: 0$/m);
});
