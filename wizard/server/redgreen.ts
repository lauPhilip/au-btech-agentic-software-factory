// Red then green (specs/proof): proof that a new or changed test really tests the change. The Wizard copies the change's test files onto
// the base commit, in a temp worktree, and runs each one there with the check's `related` command. HEAD is green already, since Verify
// starts only when all checks pass there. A test that fails on base is red then green; red, weak when its imports are missing on base
// (it fails because the code is new, not because the behaviour changed). A test that passes on base is always green, or pins old
// behaviour when it imports a file in a legacy zone (legacy: true in factory/autonomy.yaml). The result goes to .factory/results/<commit>-redgreen.json.
// The runs leave out NODE_TEST_CONTEXT, so a Wizard started from a test runner still gets real exit codes from node --test.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, matchesGlob } from "node:path";
import { readAutonomyFile } from "../../src/autonomy.ts";
import { shell, type CheckStep } from "./checks.ts";
import { changedFiles, imports, isTestFile, missingImports } from "./related.ts";

export type Kind = "red-green" | "red-weak" | "pins" | "always-green";
interface TestProof {
  file: string;
  base: "fail" | "pass";
  kind: Kind;
  legacy: boolean;
  output: string;
}
export interface RedGreen {
  commit: string;
  base: string;
  tests: TestProof[];
  skipped: string[];
  error?: string;
}
export interface RedGreenJob {
  repo: string;
  worktrees: string;
  worktree: string;
  base: string;
  commit: string;
  checks: CheckStep[];
}

const MAX_TESTS = 10;
const TAIL = 6;
const zoneOf = (dirs: string[], file: string) => dirs.some((d) => matchesGlob(file, d));

function legacyPaths(repo: string): string[] {
  const zones = (readAutonomyFile(repo).zones ?? []) as { paths: string[]; legacy?: boolean }[];
  return zones.filter((z) => z.legacy === true).flatMap((z) => z.paths);
}

function cleanEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  return env;
}

export function kindOf(base: "fail" | "pass", weak: boolean, legacy: boolean): Kind {
  if (base === "fail") return weak ? "red-weak" : "red-green";
  return legacy ? "pins" : "always-green";
}

export function testStep(checks: CheckStep[]): CheckStep | undefined {
  return checks.find((c) => c.related?.includes("{files}"));
}

function copyChanged(from: string, to: string, files: string[]): void {
  for (const f of files.filter((f) => existsSync(join(from, f)))) {
    mkdirSync(dirname(join(to, f)), { recursive: true });
    copyFileSync(join(from, f), join(to, f));
  }
}

export async function redGreen(job: RedGreenJob): Promise<RedGreen> {
  const result: RedGreen = { commit: job.commit, base: job.base, tests: [], skipped: [] };
  const step = testStep(job.checks);
  const changed = changedFiles(job.worktree, job.base);
  const tests = changed.filter((f) => isTestFile(f, step?.tests) && existsSync(join(job.worktree, f)));
  if (tests.length === 0) return result;
  if (!step) return { ...result, error: "no check in factory/wizard.yaml has a related command with {files}" };
  result.skipped = tests.slice(MAX_TESTS);
  const folders = new Set(tests.map((t) => t.split("/")[0]));
  const helpers = changed.filter((f) => folders.has(f.split("/")[0]));
  const tree = join(job.repo, job.worktrees, `redgreen-${job.commit.slice(0, 7)}-${Date.now().toString(36)}`);
  execFileSync("git", ["-C", job.repo, "worktree", "add", "--detach", tree, job.base], { stdio: "pipe" });
  try {
    copyChanged(job.worktree, tree, helpers);
    const legacy = legacyPaths(job.repo);
    for (const file of tests.slice(0, MAX_TESTS)) {
      const command = step.related!.replaceAll("{base}", job.base).replaceAll("{files}", JSON.stringify(file));
      const run = await shell(command, tree, cleanEnv());
      const base = run.ok ? "pass" : "fail";
      const weak = missingImports(tree, file).length > 0;
      const inLegacy = imports(job.worktree, file).some((f) => zoneOf(legacy, f));
      result.tests.push({ file, base, kind: kindOf(base, weak, inLegacy), legacy: inLegacy, output: run.output.trim().split("\n").slice(-TAIL).join("\n") });
    }
  } finally {
    execFileSync("git", ["-C", job.repo, "worktree", "remove", "--force", tree], { stdio: "pipe" });
    rmSync(tree, { recursive: true, force: true });
  }
  return result;
}

export function saveRedGreen(repo: string, result: RedGreen): string {
  const folder = join(repo, ".factory/results");
  mkdirSync(folder, { recursive: true });
  const path = join(folder, `${result.commit}-redgreen.json`);
  writeFileSync(path, `${JSON.stringify(result, null, 2)}\n`);
  return path;
}
