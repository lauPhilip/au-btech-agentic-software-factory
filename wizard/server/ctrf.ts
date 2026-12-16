// Check results as a CTRF report (https://ctrf.io), the open JSON format SFF-RFC-0006 builds on, so other tools can read them.
// One file per commit and scope in .factory/results/ of the main checkout, written only for runs on a clean tree. When a check failed earlier
// on the same commit and now passes, nothing changed but the result, so it is marked flaky and its retries are counted.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CheckRun } from "./checks.ts";

interface CtrfTest {
  name: string;
  status: "passed" | "failed" | "skipped";
  duration: number;
  message?: string;
  flaky?: boolean;
  retries?: number;
}

interface CtrfReport {
  reportFormat: "CTRF";
  specVersion: string;
  timestamp: string;
  generatedBy: string;
  results: {
    tool: { name: string };
    summary: { tests: number; passed: number; failed: number; pending: number; skipped: number; other: number; start: number; stop: number };
    tests: CtrfTest[];
    environment: { commit: string; extra: { scope: string } };
  };
}

const SKIPPED = "no tests import the changed files";

function toCtrf(run: CheckRun, previous?: CtrfReport, now = new Date()): CtrfReport {
  const before = new Map((previous?.results.tests ?? []).map((t) => [t.name, t]));
  const tests = run.results.map((r): CtrfTest => {
    const status = !r.ok ? "failed" : r.details[0] === SKIPPED ? "skipped" : "passed";
    const old = before.get(r.name);
    const test: CtrfTest = { name: r.name, status, duration: run.durations?.[r.name] ?? 0 };
    if (r.details.length > 0) test.message = r.details.join("\n");
    if (old && (old.status === "failed" || old.flaky)) {
      test.retries = (old.retries ?? 0) + 1;
      if (status === "passed") test.flaky = true;
    }
    return test;
  });
  const count = (s: CtrfTest["status"]) => tests.filter((t) => t.status === s).length;
  const start = run.started ? Date.parse(run.started) : now.getTime();
  return {
    reportFormat: "CTRF",
    specVersion: "0.0.0",
    timestamp: now.toISOString(),
    generatedBy: "factory-wizard",
    results: {
      tool: { name: "factory-wizard" },
      summary: {
        tests: tests.length,
        passed: count("passed"),
        failed: count("failed"),
        pending: 0,
        skipped: count("skipped"),
        other: 0,
        start,
        stop: now.getTime(),
      },
      tests,
      environment: { commit: run.commit, extra: { scope: run.scope } },
    },
  };
}

export function saveCtrf(repo: string, run: CheckRun, now = new Date()): string | undefined {
  if (!run.clean) return undefined;
  const dir = join(repo, ".factory/results");
  const path = join(dir, `${run.commit}-${run.scope}.json`);
  const previous = existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as CtrfReport) : undefined;
  mkdirSync(dir, { recursive: true });
  writeFileSync(path, `${JSON.stringify(toCtrf(run, previous, now), null, 2)}\n`);
  return path;
}
