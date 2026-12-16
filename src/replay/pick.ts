// Replay, part 1 (SWE-bench style, on the company's own history): picks recent merged pull requests that changed both code and tests and
// name an issue in their commits, and scores a replay run against the real change. An agent later gets the code before the merge and the
// issue, and the pull request's own tests decide whether it solved it. Local git first; GitHub only for the issue text.
import { execFileSync } from "node:child_process";
import type { Gh } from "../events/followup.js";

const TEST_FILE = /(^|\/)(test|tests|__tests__)\/.+\.[cm]?[jt]sx?$|\.(test|spec)\.[cm]?[jt]sx?$/;

export interface Change {
  pr: number;
  issue: number;
  title: string;
  merge: string;
  parent: string;
  tests: string[];
  code: string[];
  lines: number;
}

export interface Attempt {
  passed: number;
  total: number;
  lines: number;
  seconds: number;
  tokens?: number;
}

const git = (repo: string, args: string[]) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

export function changeLines(repo: string, from: string, to: string, isTest = TEST_FILE): number {
  return git(repo, ["diff", "--numstat", from, to])
    .split("\n")
    .filter(Boolean)
    .map((l) => l.split("\t"))
    .filter(([, , file]) => !isTest.test(file))
    .reduce((sum, [added, deleted]) => sum + (Number(added) || 0) + (Number(deleted) || 0), 0);
}

export function pickChanges(repo = ".", count = 10, isTest = TEST_FILE): Change[] {
  const merges = git(repo, ["log", "--merges", "--first-parent", "--format=%H%x09%s"]).split("\n").filter(Boolean);
  const picked: Change[] = [];
  for (const line of merges) {
    if (picked.length >= count) break;
    const [merge, subject] = line.split("\t");
    const pr = Number(/^Merge pull request #(\d+) from /.exec(subject)?.[1]);
    if (!pr) continue;
    const parent = git(repo, ["rev-parse", `${merge}^1`]).trim();
    const files = git(repo, ["diff", "--name-only", parent, merge]).split("\n").filter(Boolean);
    const tests = files.filter((f) => isTest.test(f));
    const code = files.filter((f) => !isTest.test(f));
    const subjects = git(repo, ["log", "--format=%s", `${parent}..${merge}^2`])
      .split("\n")
      .filter(Boolean);
    const issue = subjects.map((s) => [...s.matchAll(/#(\d+)/g)].map((m) => Number(m[1])).find((n) => n !== pr)).find(Boolean);
    if (tests.length === 0 || code.length === 0 || !issue) continue;
    const title =
      subjects
        .at(-1)
        ?.replace(/^\([a-z]+\):\s*/, "")
        .replace(/,? *refs #\d+/g, "")
        .replace(/\s*\(#\d+\)$/, "") ?? "";
    picked.push({ pr, issue, title, merge, parent, tests, code, lines: changeLines(repo, parent, merge, isTest) });
  }
  return picked;
}

export function replayPrompt(change: Change, gh?: Gh): string {
  const issue = gh ? (gh(`issues/${change.issue}`) as { title?: string; body?: string | null }) : undefined;
  return [
    `Solve issue #${change.issue}: ${issue?.title ?? change.title}`,
    "",
    issue?.body?.trim() || "(no issue text)",
    "",
    "Change the code so the issue is solved. Follow AGENTS.md. Do not push, open a pull request or ask questions.",
    "Hidden tests from the real change will judge your work, so write the code, not only tests.",
  ].join("\n");
}

export function score(change: Change, attempt: Attempt): { solved: boolean; passRate: number; sizeRatio: number; minutes: number; tokens?: number } {
  const passRate = attempt.total === 0 ? 0 : attempt.passed / attempt.total;
  return {
    solved: attempt.total > 0 && attempt.passed === attempt.total,
    passRate: Math.round(passRate * 100) / 100,
    sizeRatio: change.lines === 0 ? 0 : Math.round((attempt.lines / change.lines) * 100) / 100,
    minutes: Math.round(attempt.seconds / 6) / 10,
    ...(attempt.tokens ? { tokens: attempt.tokens } : {}),
  };
}

export function formatPlan(changes: Change[]): string {
  if (changes.length === 0) return "No merged pull request with code, tests and an issue number in its commits.";
  return changes.map((c) => `#${c.pr} (issue #${c.issue}) ${c.title}: ${c.code.length} code files, ${c.tests.length} test files, ${c.lines} lines`).join("\n");
}
