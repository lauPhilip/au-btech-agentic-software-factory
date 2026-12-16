// Feature tests for copier.yml: copies this template with the real Copier into a temp repo that already has its own LICENSE, README and
// .gitignore, the way an adopter does, and checks what lands (config, not our tooling) and that `factory init` then fills in the answers.
// The last test runs `factory setup`, which does the copy, init, baseline and checks in one command on a new factory-setup branch. A new file because no existing test runs Copier. Needs uv on the PATH; CI installs it for the Linux and Windows jobs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { parse as parseYaml } from "yaml";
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

test("copier keeps the adopter's LICENSE, README, .gitignore and .gitattributes, even with --overwrite", () => {
  const dir = adopterRepo({ LICENSE: "MIT\n", "README.md": "# Shop\n", ".gitignore": "bin/\n", ".gitattributes": "* text=auto\n" });
  copy(dir);
  assert.equal(readFileSync(join(dir, "LICENSE"), "utf8"), "MIT\n");
  assert.equal(readFileSync(join(dir, "README.md"), "utf8"), "# Shop\n");
  assert.equal(readFileSync(join(dir, ".gitignore"), "utf8"), "bin/\n");
  assert.equal(readFileSync(join(dir, ".gitattributes"), "utf8"), "* text=auto\n");
  assert.ok(existsSync(join(dir, "AGENTS.md")));
});

test("copier leaves out this project's own licence, community files, specs, tooling and lint files, keeps connector code, and adds the checks and depends-on workflows", () => {
  const dir = adopterRepo({});
  copy(dir);
  const ours = ["LICENSE", "CODE_OF_CONDUCT.md", "CONTRIBUTING.md", "GOVERNANCE.md", "SECURITY.md", "CITATION.cff", "CHANGELOG.md"];
  const tooling = ["src", "test", "wizard", "bin", "brand", "package.json", "package-lock.json", "tsconfig.json", "eslint.config.js", "electron-builder.yml"];
  const workflows = ["ci.yml", "codeql.yml", "scorecard.yml", "guide.yml", "installer.yml"].map((w) => `.github/workflows/${w}`);
  for (const file of [...ours, ...tooling, ...workflows]) assert.ok(!existsSync(join(dir, file)), file);
  const checks = parseYaml(readFileSync(join(dir, ".github/workflows/factory.yml"), "utf8"));
  const steps = checks.jobs.checks.steps;
  const step = (name: string) => steps.find((s: { name?: string }) => s.name === name);
  assert.equal(step("Rule checks").run, 'npm run factory -- check all "origin/${BASE_REF}..HEAD"');
  assert.equal(step("Rule checks").env.PR_OPENER, "${{ github.event.pull_request.user.login }}");
  assert.equal(step("Secret scan (every commit in the PR)").run, 'npm run factory -- secrets "origin/${BASE_REF}..HEAD"');
  assert.equal(step("New packages").run, 'npm run factory -- packages "origin/${BASE_REF}..HEAD"');
  const order = parseYaml(readFileSync(join(dir, ".github/workflows/depends-on.yml"), "utf8"));
  assert.equal(order.jobs["depends-on"].steps.at(-1).run, "npm run factory -- depends-on");
  assert.equal(order.concurrency.group, "depends-on-${{ github.event.pull_request.number }}");
  for (const folder of ["rules", "skills", "factory", "docs", "integrations"]) assert.ok(existsSync(join(dir, folder)), folder);
  for (const file of ["eslint-suppressions.json", ".prettierignore", ".dependency-cruiser.cjs"]) assert.ok(!existsSync(join(dir, file)), file);
  assert.ok(existsSync(join(dir, "integrations/hubspot/src/server.mts")), "connectors keep their code");
  assert.ok(existsSync(join(dir, "integrations/_lib/http.mts")));
  assert.deepEqual(readdirSync(join(dir, "specs")).sort(), ["README.md", "templates"]);
  assert.ok(existsSync(join(dir, "specs/templates/proposal.md")));
});

test("factory init puts the Copier owner and starting mode in CODEOWNERS and the autonomy map, with the adopter's code in its own zone", () => {
  const dir = adopterRepo({});
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "src/Invoice.cs"), "// Invoices.\n");
  copy(dir, "starting_mode=auto");
  execFileSync(process.execPath, ["--import", TSX, join(ROOT, "src/cli.ts"), "init"], { cwd: dir, stdio: "pipe" });
  const owners = readFileSync(join(dir, ".github/CODEOWNERS"), "utf8");
  const map = readFileSync(join(dir, "factory/autonomy.yaml"), "utf8");
  assert.ok(!owners.includes("@lauPhilip") && !map.includes("@lauPhilip"));
  assert.match(owners, /^\*\s+@acme\/platform$/m);
  assert.match(map, /^default_mode: auto$/m);
  const checks = parseYaml(readFileSync(join(dir, "factory/wizard.yaml"), "utf8")).checks;
  assert.deepEqual(checks, [{ name: "factory" }], "no checks for npm scripts the adopter does not have");
  const zones = parseYaml(map).zones as { name: string; paths: string[]; mode: string }[];
  assert.deepEqual(
    zones.find((z) => z.name === "src"),
    { name: "src", paths: ["src/**"], mode: "auto", owner: "@acme/platform", gates: ["ci", "human-review"] },
  );
  assert.ok(!zones.some((z) => z.name === "tooling" || z.name === "wizard"));
  assert.ok(!existsSync(join(dir, "domain/refunds")) && !existsSync(join(dir, "integrations/economic")), "no samples");
  assert.ok(!readFileSync(join(dir, "factory/wizard.yaml"), "utf8").includes("@lauPhilip"));
  assert.match(readFileSync(join(dir, "integrations/hubspot/connector.yaml"), "utf8"), /^owner: "@acme\/platform"$/m);
  assert.match(readFileSync(join(dir, ".gitignore"), "utf8"), /^\.factory\/$/m);
  execFileSync("git", ["add", "."], { cwd: dir });
  execFileSync(
    "git",
    ["-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "(add): factory setup\n\nCo-authored-by: A <a@example.com>"],
    { cwd: dir },
  );
  execFileSync(process.execPath, ["--import", TSX, join(ROOT, "src/cli.ts"), "check", "writing", "HEAD~1..HEAD"], { cwd: dir, stdio: "pipe" });
});

test("factory setup copies, fills in and checks the factory in one command, on a factory-setup branch", () => {
  const dir = adopterRepo({ "README.md": "# Shop\n" });
  const args = ["setup", "--organisation", "Acme", "--owner", "@acme/platform", "--ref", "HEAD", "--template", ROOT];
  const out = execFileSync(process.execPath, ["--import", TSX, join(ROOT, "src/cli.ts"), ...args], { cwd: dir, encoding: "utf8" });
  for (const line of [
    "✓ Make branch factory-setup",
    "✓ Copy the factory with Copier",
    "✓ Add the factory CLI (skipped)",
    "✓ Fill in owner and zones",
    "✓ Run every check",
  ])
    assert.ok(out.includes(line), `${line}\n${out}`);
  assert.equal(execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: dir, encoding: "utf8" }).trim(), "factory-setup");
  assert.match(readFileSync(join(dir, ".github/CODEOWNERS"), "utf8"), /^\*\s+@acme\/platform$/m);
  assert.equal(readFileSync(join(dir, "README.md"), "utf8"), "# Shop\n");
});
