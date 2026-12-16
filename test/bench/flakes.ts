// Flaky test report: reads the last CI runs on GitHub with gh api and lists the tests that failed. A failure is "flaky" when the same commit
// later went green (a rerun, or another run of the CI workflow), since then the code did not change and only the run did. A test that fails
// on several branches is suspect too: a real bug on one branch does not show up on the others. Sorted by flaky, then branches.
// Usage: npm run flakes -- [--runs 200] [--workflow ci.yml] [--repo owner/name]. Free: it only reads runs, jobs and job logs.
// Test names come from the node:test output ("not ok 12 - name"). Fix the top line first, at its cause. A retry would only hide it.
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";

export interface Run {
  id: number;
  sha: string;
  branch: string;
  attempt: number;
  conclusion: string | null;
  at: string;
}

export interface Failure {
  test: string;
  job: string;
  run: Run;
}

export interface FlakeRow {
  test: string;
  failed: number;
  flaky: number;
  branches: number;
  jobs: string[];
  last: string;
}

export function failedTests(log: string): string[] {
  const names = log
    .split("\n")
    .map((line) => /^\s*not ok \d+ - (.+?)\s*(# .*)?$/.exec(line.replace(/^\S+Z /, ""))?.[1])
    .filter((name): name is string => Boolean(name));
  return [...new Set(names)];
}

export function greenCommits(runs: Run[]): Set<string> {
  return new Set(runs.filter((r) => r.conclusion === "success").map((r) => r.sha));
}

export function flakeTable(failures: Failure[], runs: Run[]): FlakeRow[] {
  const green = greenCommits(runs);
  const rows = new Map<string, FlakeRow>();
  const branches = new Map<string, Set<string>>();
  for (const f of failures) {
    const row = rows.get(f.test) ?? { test: f.test, failed: 0, flaky: 0, branches: 0, jobs: [], last: "" };
    const seen = branches.get(f.test) ?? new Set<string>();
    seen.add(f.run.branch);
    branches.set(f.test, seen);
    row.branches = seen.size;
    row.failed++;
    if (green.has(f.run.sha)) row.flaky++;
    if (!row.jobs.includes(f.job)) row.jobs.push(f.job);
    if (f.run.at > row.last) row.last = f.run.at;
    rows.set(f.test, row);
  }
  return [...rows.values()].sort((a, b) => b.flaky - a.flaky || b.branches - a.branches || b.failed - a.failed || a.test.localeCompare(b.test));
}

export function formatFlakes(rows: FlakeRow[], runs: number): string {
  if (rows.length === 0) return `No failed tests in the last ${runs} CI runs.`;
  const cell = (n: number, width: number) => String(n).padStart(width);
  const lines = rows.map(
    (r) => `${cell(r.flaky, 5)}  ${cell(r.branches, 8)}  ${cell(r.failed, 6)}  ${r.last.slice(0, 10)}  ${r.jobs.join(",").padEnd(16)}  ${r.test}`,
  );
  const head = `Failed tests in the last ${runs} CI runs. Flaky: failed on a commit that later went green. Branches: how many branches it failed on.`;
  return [head, "flaky  branches  failed  last        jobs              test", ...lines].join("\n");
}

const gh = (path: string, json = true): unknown => {
  const out = execFileSync("gh", ["api", path], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  return json ? JSON.parse(out) : out;
};

function originRepo(): string {
  const url = execFileSync("git", ["remote", "get-url", "origin"], { encoding: "utf8" }).trim();
  return /github\.com[:/](.+?)(\.git)?$/.exec(url)?.[1] ?? "";
}

function readRuns(repo: string, workflow: string, count: number): Run[] {
  const runs: Run[] = [];
  for (let page = 1; runs.length < count; page++) {
    const got = (gh(`repos/${repo}/actions/workflows/${workflow}/runs?per_page=100&page=${page}`) as { workflow_runs: Record<string, never>[] }).workflow_runs;
    if (got.length === 0) break;
    for (const r of got) runs.push({ id: r.id, sha: r.head_sha, branch: r.head_branch, attempt: r.run_attempt, conclusion: r.conclusion, at: r.created_at });
  }
  return runs.slice(0, count);
}

function readFailures(repo: string, runs: Run[]): Failure[] {
  const failures: Failure[] = [];
  for (const run of runs) {
    for (let attempt = 1; attempt <= run.attempt; attempt++) {
      if (attempt === run.attempt && run.conclusion !== "failure") continue;
      const { jobs } = gh(`repos/${repo}/actions/runs/${run.id}/attempts/${attempt}/jobs`) as { jobs: { id: number; name: string; conclusion: string }[] };
      for (const job of jobs.filter((j) => j.conclusion === "failure")) {
        const log = String(gh(`repos/${repo}/actions/jobs/${job.id}/logs`, false));
        for (const test of failedTests(log)) failures.push({ test, job: job.name, run });
      }
    }
  }
  return failures;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: { runs: { type: "string", default: "200" }, workflow: { type: "string", default: "ci.yml" }, repo: { type: "string" } },
  });
  const repo = values.repo ?? originRepo();
  const runs = readRuns(repo, values.workflow, Number(values.runs));
  console.log(formatFlakes(flakeTable(readFailures(repo, runs), runs), runs.length));
}
