// Deploy record: one small JSON file per deploy or rollback in .factory/deploys/, so anyone can see later what went out, who started it,
// what it relied on, and how it ended (SFF-RFC-0009 topic). It links the acceptance record from the Wizard log for the deployed commit or
// the parents of a merge commit, and the CTRF check results saved for that commit, when they exist. Nothing is signed yet.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DeliverResult } from "./run.js";

function parents(repo: string, sha: string): string[] {
  try {
    return execFileSync("git", ["-C", repo, "rev-parse", `${sha}^@`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
      .trim()
      .split("\n")
      .filter(Boolean);
  } catch {
    return [];
  }
}

function acceptanceFor(repo: string, sha: string): object | null {
  const dir = join(repo, ".factory/wizard");
  if (!existsSync(dir)) return null;
  const up = parents(repo, sha);
  const commits = new Set([sha, ...(up.length > 1 ? up : [])]);
  const found = readdirSync(dir)
    .filter((f) => f.endsWith(".jsonl"))
    .flatMap((f) => readFileSync(join(dir, f), "utf8").split("\n"))
    .filter((l) => l.includes('"type":"acceptance"'))
    .map((l) => JSON.parse(l) as { at: string; session: string; data: { commit?: string; what?: string; decision?: string; verdict?: unknown } })
    .filter((e) => e.data.commit && commits.has(e.data.commit))
    .sort((a, b) => a.at.localeCompare(b.at))
    .at(-1);
  return found ? { at: found.at, session: found.session, commit: found.data.commit, what: found.data.what, decision: found.data.decision } : null;
}

export function writeDeployRecord(repo: string, result: DeliverResult, by: string, started: Date, kind: "deploy" | "rollback", now = new Date()): string {
  const results = join(".factory/results", `${result.sha}-full.json`);
  const record = {
    schema: 1,
    kind,
    env: result.env,
    commit: result.sha,
    previous: result.previous ?? null,
    by,
    started_at: started.toISOString(),
    finished_at: now.toISOString(),
    ok: result.ok,
    rolled_back: result.rolledBack,
    reason: result.reason ?? null,
    steps: result.steps.map((s) => ({ name: s.name, command: s.command, ok: s.ok })),
    acceptance: acceptanceFor(repo, result.sha),
    checks: existsSync(join(repo, results)) ? results.replaceAll("\\", "/") : null,
  };
  const dir = join(repo, ".factory/deploys");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${started.toISOString().replace(/[:.]/g, "-")}-${result.env}-${kind}-${result.sha.slice(0, 7)}.json`);
  writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`);
  return path;
}
