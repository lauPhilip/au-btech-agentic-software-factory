// Commit check from rules/commits.md: 2 to 3 files per commit, a tag prefix, and a Co-authored-by trailer. Trusted bots are exempt from the first and last, but only on a pull request the same bot opened.
// A Copier commit (one that adds or changes .copier-answers.yml) is exempt from the file count, since Copier writes the whole factory at once. A moved file counts once, as in the PR size check.
import { execFileSync } from "node:child_process";

export interface Commit {
  sha: string;
  message: string;
  files: string[];
  author?: string;
  opener?: string;
}

export interface Violation {
  sha: string;
  rule: string;
  detail: string;
}

export const TAGS = ["add", "fix", "refactor", "test", "docs", "chore"] as const;
export const MIN_FILES = 2;
export const MAX_FILES = 3;
export const EXEMPT_BOTS = ["dependabot[bot]"];
export const COPIER_ANSWERS = ".copier-answers.yml";

const TAG_PATTERN = new RegExp(`^\\((${TAGS.join("|")})\\): \\S`);
const CO_AUTHOR_PATTERN = /^Co-authored-by: .+ <.+@.+>$/im;

export function checkCommit(commit: Commit): Violation[] {
  const violations: Violation[] = [];
  const subject = commit.message.split("\n")[0] ?? "";
  const count = commit.files.length;
  const exempt = EXEMPT_BOTS.includes(commit.author ?? "") && commit.opener === commit.author;

  const copier = commit.files.includes(COPIER_ANSWERS);

  if (!exempt && !copier && (count < MIN_FILES || count > MAX_FILES)) {
    violations.push({
      sha: commit.sha,
      rule: "files-per-commit",
      detail: `touches ${count} files; each commit must touch ${MIN_FILES} to ${MAX_FILES}`,
    });
  }
  if (!TAG_PATTERN.test(subject)) {
    violations.push({
      sha: commit.sha,
      rule: "tag-prefix",
      detail: `subject "${subject}" must start with one of ${TAGS.map((t) => `(${t}):`).join(" ")}`,
    });
  }
  if (!exempt && !CO_AUTHOR_PATTERN.test(commit.message)) {
    violations.push({
      sha: commit.sha,
      rule: "co-author",
      detail: "missing a Co-authored-by: trailer naming the accountable human",
    });
  }
  return violations;
}

export function checkCommits(commits: Commit[]): Violation[] {
  return commits.flatMap(checkCommit);
}

function git(args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

export function readCommits(range: string, opener = process.env.PR_OPENER || undefined): Commit[] {
  const shas = git(["rev-list", "--no-merges", "--reverse", range]).split("\n").filter(Boolean);
  return shas.map((sha) => ({
    sha,
    message: git(["log", "-1", "--format=%B", sha]).trim(),
    author: git(["log", "-1", "--format=%an", sha]).trim(),
    opener,
    files: git(["diff-tree", "-M", "--no-commit-id", "--name-only", "-r", "--root", sha]).split("\n").filter(Boolean),
  }));
}
