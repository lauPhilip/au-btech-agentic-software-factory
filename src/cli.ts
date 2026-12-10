#!/usr/bin/env node
// Entry point for the factory CLI. Usage: factory check <name> [range] | factory integrations add|verify|new <name> | factory export-events [--content]
// | factory metrics [--json] | factory deliver <env> [sha] | factory deliver <env> --rollback | factory init. Exits non-zero on failure.
import { checkCommits, readCommits, type Violation } from "./checks/commits.js";
import { changedFiles, checkPrSize } from "./checks/pr-size.js";
import { checkFiles } from "./checks/files.js";
import { readAutonomy } from "./checks/autonomy.js";
import { loadConnector, readConnectors } from "./checks/connectors.js";
import { checkContract } from "./checks/contract.js";
import { readProjectChecks } from "./checks/projects.js";
import { addIntegration, newIntegration } from "./integrations.js";
import { exportEvents, readLogs } from "./events/export.js";
import { initFactory } from "./init.js";
import { computeMetrics, formatMetrics } from "./metrics/compute.js";
import { readDeliveryCheck } from "./delivery/config.js";
import { deliver, rollBack, type DeliverResult } from "./delivery/run.js";
import { createInterface } from "node:readline/promises";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

type Check = (range: string) => Violation[];

const checks: Record<string, Check> = {
  commits: (range) => checkCommits(readCommits(range)),
  "pr-size": (range) => checkPrSize(changedFiles(range), range),
  files: (range) => checkFiles(changedFiles(range)),
  autonomy: () => readAutonomy(),
  connectors: () => readConnectors(),
  projects: () => readProjectChecks(),
  delivery: () => readDeliveryCheck(),
};

function usage(): never {
  console.error(`Usage: factory check <${Object.keys(checks).join("|")}|all> [range]`);
  console.error("       factory integrations add|verify|new <name> [template]");
  console.error("       factory export-events [--content]");
  console.error("       factory metrics [--json]");
  console.error("       factory init");
  console.error("       factory deliver <env> [sha] | factory deliver <env> --rollback");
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

async function ask(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`${question} [y/N] `);
  rl.close();
  return /^y(es)?$/i.test(answer.trim());
}

function person(): string {
  try {
    return execFileSync("git", ["config", "user.name"], { encoding: "utf8" }).trim() || "unknown";
  } catch {
    return process.env.USER ?? process.env.USERNAME ?? "unknown";
  }
}

async function delivery(env: string | undefined, rest: string[]): Promise<void> {
  if (!env) usage();
  let result: DeliverResult;
  try {
    result = rest.includes("--rollback") ? await rollBack({ env, by: person() }) : await deliver({ env, sha: rest[0], by: person(), ask });
  } catch (err) {
    console.error(`✗ deliver ${env}: ${(err as Error).message}`);
    process.exit(1);
  }
  for (const s of result.steps) console.log(`${s.ok ? "✓" : "✗"} ${s.name}: ${s.command}${s.ok ? "" : `\n${s.output.trim()}`}`);
  const line = `${result.env} at ${result.sha.slice(0, 7)}${result.reason ? `: ${result.reason}` : ""}`;
  if (result.ok) console.log(`✓ deliver ${line}`);
  else console.error(`✗ deliver ${line}`);
  process.exit(result.ok ? 0 : 1);
}

const args = process.argv.slice(2);
if (args[0] === "deliver") await delivery(args[1], args.slice(2));
if (args[0] === "export-events") {
  const count = exportEvents(".", ".factory/export", args.includes("--content"));
  console.log(`✓ ${count} events written to .factory/export/events.csv and events.ocel.json`);
  process.exit(0);
}
if (args[0] === "init") {
  const result = initFactory(".");
  if (typeof result === "string") {
    console.error(`✗ init: ${result}`);
    process.exit(1);
  }
  console.log(`✓ init: ${result.length > 0 ? `updated ${result.join(" and ")}` : "nothing to change"}`);
  process.exit(0);
}
if (args[0] === "metrics") {
  const metrics = computeMetrics(readLogs("."), ".");
  console.log(args.includes("--json") ? JSON.stringify(metrics, null, 2) : formatMetrics(metrics));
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
