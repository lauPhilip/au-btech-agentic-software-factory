#!/usr/bin/env node
// Entry point for the factory CLI. Usage: factory check <name> [range] | factory integrations add|verify|new <name> | factory export-events [--content] | factory follow-up. Exits non-zero on failure.
import { checkCommits, readCommits, type Violation } from "./checks/commits.js";
import { changedFiles, checkPrSize } from "./checks/pr-size.js";
import { checkFiles } from "./checks/files.js";
import { readAutonomy } from "./checks/autonomy.js";
import { loadConnector, readConnectors } from "./checks/connectors.js";
import { checkContract } from "./checks/contract.js";
import { readProjectChecks } from "./checks/projects.js";
import { addIntegration, newIntegration } from "./integrations.js";
import { exportEvents } from "./events/export.js";
import { ghApi, reopenedIssues, revertHistory } from "./events/followup.js";
import { mkdirSync, writeFileSync } from "node:fs";
import { existsSync } from "node:fs";

type Check = (range: string) => Violation[];

const checks: Record<string, Check> = {
  commits: (range) => checkCommits(readCommits(range)),
  "pr-size": (range) => checkPrSize(changedFiles(range), range),
  files: (range) => checkFiles(changedFiles(range)),
  autonomy: () => readAutonomy(),
  connectors: () => readConnectors(),
  projects: () => readProjectChecks(),
};

function usage(): never {
  console.error(`Usage: factory check <${Object.keys(checks).join("|")}|all> [range]`);
  console.error("       factory integrations add|verify|new <name> [template]");
  console.error("       factory export-events [--content]");
  console.error("       factory follow-up [--no-github]");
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

async function integrations(action: string | undefined, name: string | undefined, template?: string): Promise<void> {
  if (!["add", "verify", "new"].includes(action ?? "") || !name) usage();
  if (action === "new") {
    const problems = newIntegration(name, template);
    for (const p of problems) console.error(`✗ ${name}: ${p}`);
    if (problems.length > 0) process.exit(1);
    console.log(`✓ ${name}: made integrations/${name}/ from the ${template ?? "typescript"} template. Fill in connector.yaml, then run integrations verify ${name}`);
    return;
  }
  if (!existsSync(`integrations/${name}/connector.yaml`)) {
    console.error(`✗ no connector module at integrations/${name}/connector.yaml`);
    process.exit(1);
  }
  if (action === "verify") {
    report(`contract ${name}`, await checkContract(loadConnector(name), `integrations/${name}/connector.yaml`));
    return;
  }
  const problems = addIntegration(name);
  for (const p of problems) console.error(`✗ ${name}: ${p}`);
  if (problems.length > 0) process.exit(1);
  console.log(`✓ ${name}: added to .mcp.json and factory/permissions.json`);
}

function followUp(github: boolean): void {
  const reverts = revertHistory(".");
  for (const e of reverts) {
    const d = e.data as { original: string; pr?: number };
    console.log(`↩ ${e.source} reverts ${d.original.slice(0, 7)}${d.pr ? ` from PR #${d.pr}` : ""}${e.zone ? ` (zone ${e.zone}, level ${e.level})` : ""}`);
  }
  if (!github) return void console.log(`✓ ${reverts.length} revert(s); skipped GitHub`);
  let reopened;
  try {
    reopened = reopenedIssues(".", ghApi("."));
  } catch (err) {
    console.error(`✗ could not read reopened issues from GitHub: ${(err as Error).message.split("\n")[0]}`);
    return void (process.exitCode = 1);
  }
  for (const e of reopened) {
    const d = e.data as { issue: number; pr?: number };
    console.log(`⟲ issue #${d.issue} reopened${d.pr ? `, closed before by PR #${d.pr}` : ""}${e.zone ? ` (zone ${e.zone}, level ${e.level})` : ""}`);
  }
  mkdirSync(".factory/wizard", { recursive: true });
  writeFileSync(".factory/wizard/follow-up.jsonl", reopened.map((e) => `${JSON.stringify(e)}\n`).join(""));
  console.log(`✓ ${reverts.length} revert(s) and ${reopened.length} reopened issue(s); export-events includes both`);
}

const args = process.argv.slice(2);
if (args[0] === "follow-up") {
  followUp(!args.includes("--no-github"));
  process.exit(process.exitCode ?? 0);
}
if (args[0] === "export-events") {
  const count = exportEvents(".", ".factory/export", args.includes("--content"));
  console.log(`✓ ${count} events written to .factory/export/events.csv and events.ocel.json`);
  process.exit(0);
}
if (args[0] === "integrations") {
  await integrations(args[1], args[2], args[3]);
  process.exit(process.exitCode ?? 0);
}
const [command, name, range = "origin/main..HEAD"] = args;
if (command !== "check" || !name || !(name in checks || name === "all")) usage();
const selected = name === "all" ? Object.keys(checks) : [name];
for (const n of selected) report(n, checks[n](range));
