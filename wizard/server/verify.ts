// Verify station inside the Wizard: a verifier thread checks a commit in its own detached worktree, with a fresh agent session that never sees
// the author's transcript. Its prompt comes from skills/verify/SKILL.md in the main checkout, and its answer ends with a verdict line.
// New and changed functions go into the prompt for a duplicate hunt (newcode.ts). When a person accepts a proposal or a change, the acceptance record names the commit and the checks and verdict it was based on.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { headOf, isCurrent, type CheckRun } from "./checks.ts";
import { examplesText, matchingExamples } from "./domain.ts";
import type { Finding } from "./findings.ts";
import { changedFunctions, type NewFunction } from "./newcode.ts";
import { criteriaText, type Criteria } from "./criteria.ts";

export const VERDICTS = ["verified", "not verified", "not verifiable"] as const;
export type Verdict = (typeof VERDICTS)[number];

export interface VerifyTask {
  base: string;
  commit: string;
  task: string;
  proposals: string[];
  criteria?: Criteria;
}

const LINE = /^\W*verdict\W*\s*(not verifiable|not verified|verified)\b/i;

export interface VerdictRecord {
  commit: string;
  verdict: Verdict;
  verifier: string;
  findings?: Finding[];
  counts?: Record<string, number>;
}

export function acceptance(what: "proposal" | "change", worktree: string, decision: string, checks?: CheckRun, verdict?: VerdictRecord, extra: object = {}) {
  const head = headOf(worktree);
  return {
    what,
    decision,
    by: "human",
    commit: head.commit,
    clean: head.clean,
    checks: checks ? { commit: checks.commit, ok: checks.ok, scope: checks.scope, current: isCurrent(checks, worktree) } : null,
    verdict: verdict ? { ...verdict, current: head.clean && verdict.commit === head.commit } : null,
    ...extra,
  };
}

export function parseVerdict(reply: string): Verdict | undefined {
  const lines = reply
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .reverse();
  for (const line of lines) {
    const match = LINE.exec(line);
    if (match) return match[1].toLowerCase() as Verdict;
  }
  return undefined;
}

export function addVerifyWorktree(repo: string, dir: string, commit: string, id: string): string {
  const path = join(repo, dir, `verify-${commit.slice(0, 7)}-${id.slice(0, 6)}`);
  execFileSync("git", ["-C", repo, "worktree", "add", "--detach", path, commit], { stdio: "pipe" });
  return path;
}

export function verifyPrompt(repo: string, task: VerifyTask): string {
  const skill = join(repo, "skills/verify/SKILL.md");
  const steps = existsSync(skill)
    ? readFileSync(skill, "utf8").replace(/^---[\s\S]*?---\s*/, "")
    : "Run the checks, try the change the way a user would, and compare it with the proposal.";
  const proposals = task.proposals.length > 0 ? task.proposals.map((p) => `- ${p}`).join("\n") : "- none found in this change";
  return [
    `Verify ${task.commit.slice(0, 7)}: ${task.task.split("\n")[0]}`,
    "",
    "You are the Verify station of this software factory. You did not write this change and you have not seen the reasoning of the agent that did.",
    `Check commit ${task.commit} against ${task.base}. This folder is a fresh worktree at that commit. Do not change code, push, approve or merge.`,
    "",
    `The task was: ${task.task}`,
    "",
    "Proposals in this change:",
    proposals,
    "",
    ...(task.criteria ? [criteriaText(task.criteria), ""] : []),
    ...[examplesText(matchingExamples(repo, [task.task, ...task.proposals].join("\n")))].filter(Boolean).flatMap((t) => [t, ""]),
    ...[duplicateHunt(changedFunctions(repo, task.base, task.commit))].filter(Boolean).flatMap((t) => [t, ""]),
    steps.trim(),
    "",
    "List each problem on its own line: Finding: <info|minor|major|blocker> <bug|security|performance|test|docs|style|other> <file>[:<line>] <what is wrong> [Fix: <suggested fix>].",
    "End your answer with one line: Verdict: verified, Verdict: not verified or Verdict: not verifiable.",
  ].join("\n");
}

export function duplicateHunt(functions: NewFunction[]): string {
  if (functions.length === 0) return "";
  return [
    "New or changed functions in this change:",
    ...functions.map((f) => `- ${f.file}:${f.line} ${f.name}`),
    "",
    "Duplicate hunt: for each function above, search the rest of the repo (rg or git grep, by what it does, not only its name) for code that already does the same thing.",
    "Spend at most 10 searches in all. Similar is not the same: read both and their callers before you decide.",
    "For each real duplicate add a line: Finding: <major|info> duplicate <file>:<line> <name> repeats <other file>:<other name>. Decision: <reuse|merge|keep>. Evidence: <why>.",
    "Use major for reuse or merge, and info for keep, with the reason both must stay. Report no line when you find no duplicate.",
  ].join("\n");
}
