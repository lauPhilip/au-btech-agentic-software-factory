#!/usr/bin/env node
// Entry point for the factory CLI. Usage: factory check <name> [range] | factory integrations add|verify|new <name> | factory token oauth | factory export-events [--content]
// | factory follow-up | factory metrics [--json] [--github] [--before <date> [--days N]] | factory replay --plan [--count N] [--json] | factory deliver <env> [sha] | factory deliver <env> --rollback | factory init
// | factory signals pull [--dry-run] | factory decisions | factory manifest | factory a11y <axe.json> [--min impact] | factory lessons [--days N] | factory readiness [--run] [--json] | factory health [--baseline]
// | factory conventions --test | factory format [range] [--write] | factory depends-on [pr-url] | factory secrets [range]. Exits non-zero on failure.
import { checkCommits, readCommits, type Violation } from "./checks/commits.js";
import { changedFiles, checkPrSize } from "./checks/pr-size.js";
import { checkFiles } from "./checks/files.js";
import { checkWritingFiles } from "./checks/writing.js";
import { readAutonomy } from "./checks/autonomy.js";
import { loadConnector, readConnectors } from "./checks/connectors.js";
import { checkContract } from "./checks/contract.js";
import { readProjectChecks } from "./checks/projects.js";
import { decisionIndex, readDecisionChecks, readDecisions } from "./checks/decisions.js";
import { readDomainCheck } from "./checks/domain.js";
import { buildManifest } from "./manifest.js";
import { addIntegration, newIntegration } from "./integrations.js";
import { oauthToken } from "./token.js";
import { ghApi, reopenedIssues, revertHistory } from "./events/followup.js";
import { exportEvents, readLogs } from "./events/export.js";
import { initFactory } from "./init.js";
import { computeMetrics, formatMetrics } from "./metrics/compute.js";
import { findLessons, formatLessons } from "./metrics/lessons.js";
import { agentPulls, approvalsFrom } from "./metrics/advice.js";
import { formatPlan, pickChanges } from "./replay/pick.js";
import { baseline, formatBaseline } from "./metrics/baseline.js";
import { readDeliveryCheck } from "./delivery/config.js";
import { readCardsCheck } from "./checks/cards.js";
import { readIntentCheck } from "./checks/intent.js";
import { readConventions, readConventionsCheck, testConventions } from "./checks/conventions.js";
import { readHealthCheck } from "./checks/health.js";
import { health } from "./health/run.js";
import { security } from "./security/cli.js";
import { cliGh, issueFor, listSignals, pullSignals, readDeploys } from "./signals.js";
import { deliver, rollBack, type DeliverResult } from "./delivery/run.js";
import { formatReadiness, readiness, realProbe } from "./readiness.js";
import { a11yViolations, readImpact } from "./a11y.js";
import { checkFormat } from "./format.js";
import { readDependsOn } from "./checks/depends-on.js";
import { createInterface } from "node:readline/promises";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

type Check = (range: string) => Violation[];

const checks: Record<string, Check> = {
  commits: (range) => checkCommits(readCommits(range)),
  "pr-size": (range) => checkPrSize(changedFiles(range), range),
  files: (range) => checkFiles(changedFiles(range)),
  writing: (range) => checkWritingFiles(changedFiles(range), range),
  autonomy: () => readAutonomy(),
  connectors: () => readConnectors(),
  projects: () => readProjectChecks(),
  delivery: () => readDeliveryCheck(),
  decisions: () => readDecisionChecks(),
  domain: () => readDomainCheck(),
  intent: () => readIntentCheck(),
  cards: () => readCardsCheck(),
  conventions: (range) => readConventionsCheck(changedFiles(range)),
  health: () => readHealthCheck(),
};

function usage(): never {
  console.error(`Usage: factory check <${Object.keys(checks).join("|")}|all> [range]`);
  console.error("       factory integrations add|verify|new <name> [template] | factory token oauth --url <https> --client-id <VAR> --client-secret <VAR>");
  console.error("       factory export-events [--content] | factory follow-up [--no-github]");
  console.error("       factory metrics [--json] [--github] [--before <date> [--days N]]");
  console.error("       factory replay --plan [--count N] [--json]");
  console.error("       factory init | factory format [range] [--write]");
  console.error("       factory depends-on [pr-url] | factory conventions --test");
  console.error("       factory health [--baseline] | factory secrets [range]");
  console.error("       factory deliver <env> [sha] | factory deliver <env> --rollback");
  console.error("       factory signals pull [--dry-run]");
  console.error("       factory readiness [--run] [--json] | factory lessons [--days N]");
  console.error("       factory decisions | factory manifest");
  console.error("       factory a11y <axe-results.json> [--min minor|moderate|serious|critical]");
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
    console.log(
      `✓ ${name}: made integrations/${name}/ from the ${template ?? "typescript"} template. Fill in connector.yaml, then run integrations verify ${name}`,
    );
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
    console.log(`↩ ${e.source} reverts ${d.original.slice(0, 7)}${d.pr ? ` from PR #${d.pr}` : ""}${e.zone ? ` (zone ${e.zone}, ${e.mode})` : ""}`);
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
    console.log(`⟲ issue #${d.issue} reopened${d.pr ? `, closed before by PR #${d.pr}` : ""}${e.zone ? ` (zone ${e.zone}, ${e.mode})` : ""}`);
  }
  mkdirSync(".factory/wizard", { recursive: true });
  writeFileSync(".factory/wizard/follow-up.jsonl", reopened.map((e) => `${JSON.stringify(e)}\n`).join(""));
  console.log(`✓ ${reverts.length} revert(s) and ${reopened.length} reopened issue(s); export-events includes both`);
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

async function signals(action: string | undefined, dry: boolean): Promise<void> {
  if (action !== "pull") usage();
  if (!existsSync("integrations/signals/connector.yaml")) {
    console.error("✗ no connector module at integrations/signals/connector.yaml");
    process.exit(1);
  }
  try {
    const list = await listSignals(loadConnector("signals"));
    const deploys = readDeploys(".");
    if (dry) {
      for (const s of list) console.log(`• ${issueFor(s, deploys).title} [${s.fingerprint}]`);
      console.log(`✓ ${list.length} firing alert(s); dry run, no issues opened`);
      return;
    }
    const { opened, skipped } = pullSignals(list, deploys, cliGh("."));
    for (const url of opened) console.log(`✓ opened ${url}`);
    console.log(`✓ ${opened.length} issue(s) opened, ${skipped.length} alert(s) already have one`);
  } catch (err) {
    console.error(`✗ signals: ${(err as Error).message.split("\n")[0]}`);
    process.exitCode = 1;
  }
}

const args = process.argv.slice(2);
if (args[0] === "signals") {
  await signals(args[1], args.includes("--dry-run"));
  process.exit(process.exitCode ?? 0);
}
if (args[0] === "follow-up") {
  followUp(!args.includes("--no-github"));
  process.exit(process.exitCode ?? 0);
}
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
  console.log(`✓ init: ${result.length > 0 ? `updated ${result.join(", ")}` : "nothing to change"}`);
  process.exit(0);
}
if (args[0] === "readiness") {
  const items = readiness(".", realProbe("."), args.includes("--run"));
  console.log(args.includes("--json") ? JSON.stringify(items, null, 2) : formatReadiness(items));
  process.exit(items.some((i) => i.level === "block") ? 1 : 0);
}
if (args[0] === "lessons") {
  const days = Number(args[args.indexOf("--days") + 1]) || 7;
  console.log(formatLessons(findLessons(readLogs("."), { days }), days));
  process.exit(0);
}
if (args[0] === "a11y") {
  if (!args[1] || !existsSync(args[1])) usage();
  const at = args.indexOf("--min");
  report("a11y", a11yViolations(JSON.parse(readFileSync(args[1], "utf8")), readImpact(at > 0 ? args[at + 1] : undefined)));
  process.exit(process.exitCode ?? 0);
}
if (args[0] === "decisions") {
  const index = decisionIndex(readDecisions());
  mkdirSync(".factory", { recursive: true });
  writeFileSync(".factory/decisions.json", `${JSON.stringify(index, null, 2)}\n`);
  console.log(`✓ ${index.length} decisions written to .factory/decisions.json`);
  process.exit(0);
}
if (args[0] === "manifest") {
  const manifest = buildManifest(".");
  mkdirSync(".factory", { recursive: true });
  writeFileSync(".factory/manifest.json", `${JSON.stringify(manifest, null, 2)}\n`);
  for (const s of manifest.conformance as { rfc: string; area: string; score: number; reason: string }[])
    console.log(`${String(s.score).padStart(2)}/10 ${s.area} (${s.rfc}): ${s.reason}`);
  console.log("✓ manifest written to .factory/manifest.json");
  process.exit(0);
}
if (args[0] === "metrics" && args.includes("--before")) {
  const days = args.includes("--days") ? Number(args[args.indexOf("--days") + 1]) : 90;
  const b = baseline(".", args[args.indexOf("--before") + 1] ?? "", days);
  console.log(args.includes("--json") ? JSON.stringify(b, null, 2) : formatBaseline(b));
  process.exit(0);
}
if (args[0] === "format") {
  report("format", await checkFormat(changedFiles(args.find((a, i) => i > 0 && !a.startsWith("--")) ?? "origin/main..HEAD"), ".", args.includes("--write")));
  process.exit(process.exitCode ?? 0);
}
if (args[0] === "depends-on") {
  report("depends-on", readDependsOn(args[1]));
  process.exit(process.exitCode ?? 0);
}
if (args[0] === "conventions" && args[1] === "--test") {
  const { rules, violations } = readConventions();
  report("conventions examples", [...violations, ...testConventions(rules)]);
  process.exit(process.exitCode ?? 0);
}
if (args[0] === "health") {
  const r = health(".", args.includes("--baseline"));
  r.out.forEach((l) => console.log(l));
  r.err.forEach((l) => console.error(l));
  process.exit(r.code);
}
if (args[0] === "secrets") process.exit(security(args));
if (args[0] === "metrics") {
  const approvals = args.includes("--github")
    ? approvalsFrom(
        ghApi("."),
        agentPulls(".")
          .map((p) => p.pr)
          .slice(0, 200),
      )
    : undefined;
  const metrics = computeMetrics(readLogs("."), ".", approvals);
  console.log(args.includes("--json") ? JSON.stringify(metrics, null, 2) : formatMetrics(metrics));
  process.exit(0);
}
if (args[0] === "replay") {
  const count = Number(args[args.indexOf("--count") + 1]) || 10;
  const changes = pickChanges(".", args.includes("--count") ? count : 10);
  console.log(args.includes("--json") ? JSON.stringify(changes, null, 2) : formatPlan(changes));
  process.exit(0);
}
if (args[0] === "token" && args[1] === "oauth") {
  console.log(JSON.stringify(await oauthToken(args.slice(2))));
  process.exit(0);
}
if (args[0] === "integrations") {
  await integrations(args[1], args[2], args[3]);
  process.exit(process.exitCode ?? 0);
}
const [command, name, range = "origin/main..HEAD"] = args;
if (command !== "check" || !name || !(name in checks || name === "all")) usage();
const selected = name === "all" ? Object.keys(checks) : [name];
const run = (n: string): Violation[] => {
  try {
    return checks[n](range);
  } catch (err) {
    const ref = /ambiguous argument '([^']+)'|bad revision '([^']+)'/.exec(String((err as Error).message));
    if (!ref) throw err;
    console.error(`✗ ${n}: ${ref[1] ?? ref[2]} not found. Run "git fetch origin main", or pass a range such as HEAD~1..HEAD.`);
    process.exit(2);
  }
};
for (const n of selected) report(n, run(n));
