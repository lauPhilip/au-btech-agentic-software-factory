#!/usr/bin/env node
// Entry point for the factory CLI. Usage: factory check <name> [range]. Exits non-zero when a rule is broken.
import { checkCommits, readCommits, type Violation } from "./checks/commits.js";
import { changedFiles, checkPrSize } from "./checks/pr-size.js";
import { checkFiles } from "./checks/files.js";
import { readAutonomy } from "./checks/autonomy.js";

type Check = (range: string) => Violation[];

const checks: Record<string, Check> = {
  commits: (range) => checkCommits(readCommits(range)),
  "pr-size": (range) => checkPrSize(changedFiles(range), range),
  files: (range) => checkFiles(changedFiles(range)),
  autonomy: () => readAutonomy(),
};

function usage(): never {
  console.error(`Usage: factory check <${Object.keys(checks).join("|")}|all> [range]`);
  process.exit(2);
}

function report(name: string, violations: Violation[]): void {
  if (violations.length === 0) {
    console.log(`✓ ${name}: no violations`);
    return;
  }
  console.error(`✗ ${name}: ${violations.length} violation(s)`);
  for (const v of violations) {
    console.error(`  ${v.sha.length === 40 ? v.sha.slice(0, 7) : v.sha} [${v.rule}] ${v.detail}`);
  }
  process.exitCode = 1;
}

const [command, name, range = "origin/main..HEAD"] = process.argv.slice(2);
if (command !== "check" || !name || !(name in checks || name === "all")) usage();
const selected = name === "all" ? Object.keys(checks) : [name];
for (const n of selected) report(n, checks[n](range));
