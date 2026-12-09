#!/usr/bin/env node
// Entry point for the factory CLI. Usage: factory check <name> [options]. Exits non-zero when a rule is broken.
import { checkCommits, readCommits, type Violation } from "./checks/commits.js";

type Check = (args: string[]) => Violation[];

const checks: Record<string, Check> = {
  commits: (args) => checkCommits(readCommits(args[0] ?? "origin/main..HEAD")),
};

function usage(): never {
  console.error(`Usage: factory check <${Object.keys(checks).join("|")}> [range]`);
  process.exit(2);
}

function report(name: string, violations: Violation[]): void {
  if (violations.length === 0) {
    console.log(`✓ ${name}: no violations`);
    return;
  }
  console.error(`✗ ${name}: ${violations.length} violation(s)`);
  for (const v of violations) {
    console.error(`  ${v.sha.slice(0, 7)} [${v.rule}] ${v.detail}`);
  }
  process.exitCode = 1;
}

const [command, name, ...rest] = process.argv.slice(2);
if (command !== "check" || !name || !(name in checks)) usage();
report(name, checks[name](rest));
