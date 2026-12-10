// Review support for Wizard threads: the worktree's changes against the session's base commit with each file's zone, the factory check CLI run inside the worktree, and opening a draft pull request with the GitHub CLI.
import { execFile, execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { zoneFor, type AutonomyMap } from "./gate.ts";

const run = promisify(execFile);
const MAX_BYTES = 200_000;

export interface FileChange {
  path: string;
  status: "added" | "modified" | "deleted";
  zone: string;
  level: number;
  committed: boolean;
  oldText: string;
  newText: string;
}

export interface CheckResult {
  name: string;
  ok: boolean;
  details: string[];
}

function git(cwd: string, args: string[]): string {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", maxBuffer: 20_000_000 });
}

function lines(text: string): string[] {
  return text.split("\n").filter(Boolean);
}

function readText(path: string): string {
  if (!existsSync(path)) return "";
  if (statSync(path).size > MAX_BYTES) return "(file too large to show)";
  return readFileSync(path, "utf8");
}

export function changes(worktree: string, base: string, map: AutonomyMap): FileChange[] {
  const against = lines(git(worktree, ["diff", "--name-status", "--no-renames", base]));
  const untracked = lines(git(worktree, ["ls-files", "--others", "--exclude-standard"]));
  const uncommitted = new Set([...lines(git(worktree, ["diff", "--name-only", "HEAD"])), ...untracked]);
  const entries = [...against.map((l) => l.split("\t") as [string, string]), ...untracked.map((p) => ["A", p] as [string, string])];
  return entries.map(([code, path]) => {
    const status = code === "A" ? "added" : code === "D" ? "deleted" : "modified";
    const { zone, level } = zoneFor(map, path);
    return {
      path,
      status,
      zone,
      level,
      committed: !uncommitted.has(path),
      oldText: status === "added" ? "" : git(worktree, ["show", `${base}:${path}`]).slice(0, MAX_BYTES),
      newText: status === "deleted" ? "" : readText(join(worktree, path)),
    };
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

export async function runChecks(repo: string, worktree: string, base: string): Promise<{ ok: boolean; results: CheckResult[]; output: string }> {
  const args = [join(repo, "node_modules/tsx/dist/cli.mjs"), join(repo, "src/cli.ts"), "check", "all", `${base}..HEAD`];
  try {
    const { stdout, stderr } = await run(process.execPath, args, { cwd: worktree, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
    const output = stdout + stderr;
    return { ok: true, results: parseChecks(output), output };
  } catch (err) {
    const { stdout = "", stderr = "" } = err as { stdout?: string; stderr?: string };
    const output = stdout + stderr;
    return { ok: false, results: parseChecks(output), output };
  }
}

export async function openDraftPr(worktree: string, branch: string, title: string, body: string): Promise<string> {
  await run("git", ["-C", worktree, "push", "-u", "origin", branch]);
  const { stdout } = await run("gh", ["pr", "create", "--draft", "--head", branch, "--title", title, "--body", body], { cwd: worktree });
  return lines(stdout).at(-1) ?? "";
}
