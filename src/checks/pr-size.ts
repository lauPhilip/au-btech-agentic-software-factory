// Pull request size check from rules/commits.md: a pull request changes at most 8 files, unless it is a Copier setup or update PR (it changes .copier-answers.yml).
import { execFileSync } from "node:child_process";
import { COPIER_ANSWERS, type Violation } from "./commits.js";

export const MAX_PR_FILES = 8;

export function checkPrSize(files: string[], range: string): Violation[] {
  if (files.length <= MAX_PR_FILES || files.includes(COPIER_ANSWERS)) return [];
  return [{ sha: range, rule: "pr-size", detail: `changes ${files.length} files; a pull request may change at most ${MAX_PR_FILES}` }];
}

export function changedFiles(range: string): string[] {
  const base = range.includes("..") ? range.replace(/\.{2,3}/, "...") : `${range}...HEAD`;
  return execFileSync("git", ["diff", "--name-only", base], { encoding: "utf8" }).split("\n").filter(Boolean);
}
