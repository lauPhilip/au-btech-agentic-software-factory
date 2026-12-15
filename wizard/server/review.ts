// Review support for Wizard threads: the worktree's changes against the session's base commit with each file's zone, and opening a draft pull request with the GitHub CLI.
// A thread whose prompt starts with "Work on issue #N" gets "Closes #N" at the top of its pull request body, so merging closes the issue.
// The checks themselves run in checks.ts.
import { execFile, execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { zoneFor, type AutonomyMap } from "./gate.ts";

export { parseChecks, type CheckResult } from "./checks.ts";

const run = promisify(execFile);
const MAX_BYTES = 200_000;

export interface FileChange {
  path: string;
  status: "added" | "modified" | "deleted";
  zone: string;
  mode: string;
  committed: boolean;
  oldText: string;
  newText: string;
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
    const { zone, mode } = zoneFor(map, path);
    return {
      path,
      status,
      zone,
      mode,
      committed: !uncommitted.has(path),
      oldText: status === "added" ? "" : git(worktree, ["show", `${base}:${path}`]).slice(0, MAX_BYTES),
      newText: status === "deleted" ? "" : readText(join(worktree, path)),
    };
  });
}

export function closesLine(prompt: string): string {
  const issue = /^Work on issue #(\d+)\b/.exec(prompt)?.[1];
  return issue ? `Closes #${issue}.\n\n` : "";
}

export async function openDraftPr(worktree: string, branch: string, title: string, body: string): Promise<string> {
  await run("git", ["-C", worktree, "push", "-u", "origin", branch]);
  const { stdout } = await run("gh", ["pr", "create", "--draft", "--head", branch, "--title", title, "--body", body], { cwd: worktree });
  return lines(stdout).at(-1) ?? "";
}
