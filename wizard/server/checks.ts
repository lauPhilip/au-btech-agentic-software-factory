// Check runner for Wizard threads: runs the named check commands from factory/wizard.yaml in a worktree and ties the result to the commit it ran on.
// A result counts only for that commit and a clean tree. It has no Electron code, so a shared company runner can call it too.
// In the inner loop a check with a `related` command runs only the tests that import a changed file (see related.ts); the full suite runs before a PR.
// A check with `stage: pr` (a slow whole-repo scan) is skipped in the inner loop and runs only in the full run.
// The built-in check "factory" runs `factory check all <base>..HEAD` and lists each rule check on its own line; when it cannot run it adds no line.
// All checks run at the same time, so a run takes as long as its slowest check; results and output keep the order of wizard.yaml.
// It uses the template's own src/cli.ts, else the CLI the repo installed as a dev dependency. A repo with no package.json (.NET, COBOL) gets the Wizard's bundled copy, and the result says so.
import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { changedFiles, needsAll, relatedTests } from "./related.ts";

export interface CheckStep {
  name: string;
  run?: string;
  related?: string;
  tests?: string;
  on_fail?: "retry" | "person";
  stage?: "turn" | "pr";
}

export type Scope = "full" | "related";

export interface CheckResult {
  name: string;
  ok: boolean;
  details: string[];
}

export interface CheckRun {
  commit: string;
  clean: boolean;
  ok: boolean;
  scope: Scope;
  results: CheckResult[];
  output: string;
  stale?: boolean;
  started?: string;
  durations?: Record<string, number>;
}

export const DEFAULT_CHECKS: CheckStep[] = [{ name: "factory" }];
const TAIL = 8;
const KEEP = 20_000;

export function readChecks(raw: unknown): CheckStep[] {
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_CHECKS;
  return raw.map((c: Partial<CheckStep>, i) => {
    if (typeof c?.name !== "string" || !c.name) throw new Error(`checks[${i}] in factory/wizard.yaml needs a name`);
    if (c.name !== "factory" && typeof c.run !== "string") throw new Error(`check "${c.name}" in factory/wizard.yaml needs a run command`);
    if (c.on_fail !== undefined && c.on_fail !== "retry" && c.on_fail !== "person")
      throw new Error(`check "${c.name}" in factory/wizard.yaml: on_fail is retry or person`);
    if (c.stage !== undefined && c.stage !== "turn" && c.stage !== "pr") throw new Error(`check "${c.name}" in factory/wizard.yaml: stage is turn or pr`);
    return { name: c.name, run: c.run, related: c.related, tests: c.tests, on_fail: c.on_fail, stage: c.stage };
  });
}

export function parseChecks(output: string): CheckResult[] {
  const results: CheckResult[] = [];
  for (const line of output.split("\n")) {
    const head = /^([✓✗]) ([\w-]+):/.exec(line);
    if (head) results.push({ name: head[2], ok: head[1] === "✓", details: [] });
    else if (line.trim() && results.length > 0) results.at(-1)!.details.push(line.trim());
  }
  return results;
}

export function headOf(worktree: string): { commit: string; clean: boolean } {
  const git = (...args: string[]) => execFileSync("git", ["-C", worktree, ...args], { encoding: "utf8" }).trim();
  return { commit: git("rev-parse", "HEAD"), clean: git("status", "--porcelain") === "" };
}

export function isCurrent(run: CheckRun | undefined, worktree: string): boolean {
  if (!run) return false;
  const now = headOf(worktree);
  return run.clean && now.clean && run.commit === now.commit;
}

export function shell(command: string, cwd: string, env: NodeJS.ProcessEnv, timeout?: number): Promise<{ ok: boolean; output: string }> {
  return new Promise((done) => {
    let output = "";
    const child = spawn(command, { cwd, env, shell: true, stdio: ["ignore", "pipe", "pipe"], timeout });
    const keep = (chunk: Buffer) => (output = (output + chunk.toString()).slice(-KEEP));
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    child.on("error", (err) => done({ ok: false, output: `${output}${err.message}\n` }));
    child.on("close", (code) => done({ ok: code === 0, output }));
  });
}

export const BUNDLED_CLI = join(import.meta.dirname, "factory.js");
const PACKAGE = "node_modules/agentic-software-factory/bin/factory.mjs";

export function factoryCommand(repo: string, base: string, bundled = BUNDLED_CLI): { command: string; bundled: boolean } | undefined {
  const quote = (s: string) => JSON.stringify(s);
  const args = ["check", "all", `${base}..HEAD`];
  const own = join(repo, "src/cli.ts");
  const tsx = join(repo, "node_modules/tsx/dist/cli.mjs");
  const noPackage = !existsSync(join(repo, "package.json"));
  const cli =
    existsSync(own) && existsSync(tsx)
      ? [tsx, own]
      : existsSync(join(repo, PACKAGE))
        ? [join(repo, PACKAGE)]
        : noPackage && existsSync(bundled)
          ? [bundled]
          : undefined;
  if (!cli) return undefined;
  return { command: [process.execPath, ...cli, ...args].map(quote).join(" "), bundled: cli[0] === bundled };
}

function tail(output: string): string[] {
  return output.trim().split("\n").filter(Boolean).slice(-TAIL);
}

function pickCommand(step: CheckStep, worktree: string, base: string, scope: Scope): string | undefined {
  if (step.stage === "pr" && scope !== "full") return undefined;
  if (scope === "full" || !step.related) return step.run!.replaceAll("{base}", base);
  const changed = changedFiles(worktree, base);
  if (needsAll(changed)) return step.run!.replaceAll("{base}", base);
  const tests = relatedTests(worktree, changed, step.tests);
  return tests.length === 0 ? undefined : step.related.replaceAll("{base}", base).replaceAll("{files}", tests.map((t) => JSON.stringify(t)).join(" "));
}

export async function runChecks(
  repo: string,
  worktree: string,
  base: string,
  steps: CheckStep[] = DEFAULT_CHECKS,
  scope: Scope = "full",
  bundled = BUNDLED_CLI,
): Promise<CheckRun> {
  const before = headOf(worktree);
  const started = new Date().toISOString();
  const durations: Record<string, number> = {};
  const ran = await Promise.all(
    steps.map(async (step) => {
      const builtIn = step.name === "factory" && !step.run;
      const factory = builtIn ? factoryCommand(repo, base, bundled) : undefined;
      if (builtIn && !factory)
        return { step, builtIn, factory, missing: true, ok: false, output: "Cannot find module agentic-software-factory: run npm ci in the repo once.\n" };
      const command = factory ? factory.command : pickCommand(step, worktree, base, scope);
      if (command === undefined) return { step, builtIn, factory, skipped: true, ok: true, output: "" };
      const t0 = Date.now();
      const result = await shell(command, worktree, builtIn ? { ...process.env, ELECTRON_RUN_AS_NODE: "1" } : process.env);
      durations[step.name] = Date.now() - t0;
      return { step, builtIn, factory, ...result };
    }),
  );
  const results: CheckResult[] = [];
  let output = "";
  for (const { step, builtIn, factory, ok, output: text, ...rest } of ran) {
    if ("missing" in rest) {
      output += `$ factory\n${text}`;
      continue;
    }
    if (factory?.bundled) results.push({ name: "factory-cli", ok: true, details: ["This repo has no factory CLI installed, so the Wizard's own copy ran."] });
    if ("skipped" in rest) {
      results.push({ name: step.name, ok: true, details: [step.stage === "pr" ? "runs before a pull request only" : "no tests import the changed files"] });
      continue;
    }
    output += `$ ${step.name}\n${text}\n`;
    const parsed = builtIn ? parseChecks(text) : [];
    if (parsed.length > 0 && ok === parsed.every((r) => r.ok)) results.push(...parsed);
    else if (!builtIn || ok) results.push({ name: step.name, ok, details: ok ? [] : tail(text) });
  }
  const after = headOf(worktree);
  const clean = before.clean && after.clean && before.commit === after.commit;
  return { commit: before.commit, clean, ok: ran.every((r) => r.ok), scope, results, output: output.slice(-KEEP), started, durations };
}
