// Mutation testing on changed files, opt-in (specs/proof): `mutation:` in factory/wizard.yaml names the adopter's own command, such as
// Stryker in incremental mode, with {files} for the changed source files, and where it writes its report. When Verify starts, the Wizard
// runs it in a temp worktree at the verified commit and reads the report in the open mutation-testing-elements format that Stryker JS,
// Stryker.NET and others write. A file whose score is under min_score is listed as weak, a note for the reviewer that never blocks.
// Off when the key is missing. The proof record waits for it. Score: killed and timed out mutants over those plus survived and uncovered ones.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { isCodeFile } from "../../src/checks/files.ts";
import { shell } from "./checks.ts";
import { changedFiles, isTestFile } from "./related.ts";

export interface MutationConfig {
  run: string;
  report: string;
  minScore: number;
}
export interface MutationResult {
  commit: string;
  files: { file: string; score: number; survived: number }[];
  low: string[];
  error?: string;
}
interface MutationJob {
  repo: string;
  worktrees: string;
  worktree: string;
  base: string;
  commit: string;
  config: MutationConfig;
  tests?: string;
}
type Report = { files?: Record<string, { mutants?: { status?: string }[] }> };

const TIMEOUT = 30 * 60_000;
const DETECTED = ["Killed", "Timeout"];
const MISSED = ["Survived", "NoCoverage"];

export function readMutation(raw: unknown): MutationConfig | undefined {
  if (raw === undefined || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.run !== "string" || !r.run.includes("{files}")) throw new Error("mutation in factory/wizard.yaml needs a run command with {files}");
  if (typeof r.report !== "string") throw new Error("mutation in factory/wizard.yaml needs report, the path of its JSON report");
  return { run: r.run, report: r.report, minScore: Number(r.min_score ?? 60) };
}

export function scoreReport(report: Report, files: string[], minScore: number): Pick<MutationResult, "files" | "low"> {
  const entries = Object.entries(report.files ?? {});
  const scored = files.flatMap((file) => {
    const mutants = entries.find(([path]) => path.replaceAll("\\", "/").endsWith(file))?.[1].mutants ?? [];
    const found = mutants.filter((m) => DETECTED.includes(m.status ?? "")).length;
    const missed = mutants.filter((m) => MISSED.includes(m.status ?? "")).length;
    if (found + missed === 0) return [];
    return [{ file, score: Math.round((100 * found) / (found + missed)), survived: missed }];
  });
  return { files: scored, low: scored.filter((f) => f.score < minScore).map((f) => f.file) };
}

export async function runMutation(job: MutationJob): Promise<MutationResult> {
  const files = changedFiles(job.worktree, job.base).filter(
    (f) => isCodeFile(f) && !/\.s?css$/.test(f) && !isTestFile(f, job.tests) && existsSync(join(job.worktree, f)),
  );
  if (files.length === 0) return { commit: job.commit, files: [], low: [] };
  const tree = join(job.repo, job.worktrees, `mutation-${job.commit.slice(0, 7)}-${Date.now().toString(36)}`);
  execFileSync("git", ["-C", job.repo, "worktree", "add", "--detach", tree, job.commit], { stdio: "pipe" });
  try {
    const run = await shell(job.config.run.replaceAll("{files}", files.map((f) => JSON.stringify(f)).join(" ")), tree, process.env, TIMEOUT);
    const path = join(tree, job.config.report);
    if (!existsSync(path))
      return { commit: job.commit, files: [], low: [], error: `no report at ${job.config.report}${run.ok ? "" : `: ${run.output.trim().split("\n").at(-1)}`}` };
    return { commit: job.commit, ...scoreReport(JSON.parse(readFileSync(path, "utf8")) as Report, files, job.config.minScore) };
  } finally {
    execFileSync("git", ["-C", job.repo, "worktree", "remove", "--force", tree], { stdio: "pipe" });
    rmSync(tree, { recursive: true, force: true });
  }
}
