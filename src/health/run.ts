// `factory health [--baseline]`: runs the dead-code tools listed in factory/health/tools.yaml, applies the exceptions file and the baseline
// in factory/health/baseline.json, and fails on new findings only. --baseline writes the baseline the first time and after that only shrinks it.
// Tools run through the shell in the repo root; their exit code is ignored, since tools like Vulture exit non-zero when they find something.
// A tool's match keeps only the lines that match it, such as IDE0051 warnings in a dotnet build log.
import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { findingKey, readExceptions, type Finding } from "../checks/health.js";
import { nextBaseline, parseKnip, parseLines, ratchet } from "./findings.js";
import { keepLines, type HealthTool as Tool } from "./recipes.js";

const TOOLS_FILE = "factory/health/tools.yaml";
const BASELINE_FILE = "factory/health/baseline.json";

const output = (cmd: string, cwd: string): string => {
  try {
    return execSync(cmd, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  } catch (err) {
    const out = (err as { stdout?: string }).stdout;
    if (out) return out;
    throw new Error(
      `${cmd} failed: ${
        String((err as { stderr?: string }).stderr ?? (err as Error).message)
          .trim()
          .split("\n")[0]
      }`,
    );
  }
};

const show = (f: Finding) => `  ${f.tool} ${f.file} ${f.name === f.file ? "(whole file)" : f.name}`;

export function health(root: string, writeBaseline: boolean): { out: string[]; err: string[]; code: number } {
  const path = join(root, TOOLS_FILE);
  if (!existsSync(path)) return { out: [], err: [`✗ health: no ${TOOLS_FILE}. List your dead-code tools there; see rules/code-health.md.`], code: 2 };
  const tools = ((parse(readFileSync(path, "utf8")) as { tools?: Tool[] } | null)?.tools ?? []).filter((t) => t?.name && t?.run);
  const broken: string[] = [];
  const findings = tools.flatMap((t) => {
    try {
      const text = output(t.run, root);
      return t.format === "knip" ? parseKnip(text, t.name) : parseLines(keepLines(text, t.match), t.name);
    } catch (e) {
      broken.push(`✗ health: tool ${t.name} did not run: ${(e as Error).message}`);
      return [];
    }
  });
  if (broken.length) return { out: [], err: broken, code: 2 };
  const { entries, violations } = readExceptions(root);
  const basePath = join(root, BASELINE_FILE);
  const baseline = existsSync(basePath) ? (JSON.parse(readFileSync(basePath, "utf8")) as string[]) : undefined;
  const r = ratchet(findings, entries, baseline);
  const out: string[] = [];
  const err: string[] = violations.map((v) => `  ${v.sha} [${v.rule}] ${v.detail}`);
  if (writeBaseline) {
    const next = nextBaseline(r, baseline);
    writeFileSync(basePath, JSON.stringify(next, null, 2) + "\n");
    out.push(`✓ health: baseline has ${next.length} finding(s)${baseline ? `, ${baseline.length - next.length} fewer` : ""}`);
    return { out, err, code: err.length ? 1 : 0 };
  }
  for (const e of r.stale) err.push(`  ${findingKey(e)} [health-stale] the exception matches no finding; remove it`);
  if (r.fresh.length) err.push(`✗ health: ${r.fresh.length} new finding(s). Remove the code, or add a reviewed exception:`, ...r.fresh.map(show));
  if (!r.fresh.length && !err.length) out.push(`✓ health: no new findings`);
  if (r.old.length) out.push(`  ${r.old.length} old finding(s) in the baseline to clean up`);
  if (r.fixed.length) out.push(`  ${r.fixed.length} fixed since the baseline; run "factory health --baseline" to lock that in`);
  return { out, err, code: err.length ? 1 : 0 };
}
