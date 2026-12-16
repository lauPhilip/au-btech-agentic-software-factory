// Proof record and gate (specs/proof, ADR-0007): after Verify, the Wizard writes .factory/results/<commit>-proof.json with each criterion,
// its status and its evidence. Status is proven, gaps or not proven (no verdict, or Verify did not verify). proofHold says why a draft PR
// must wait: no current record, or not proven, holds every run; gaps hold auto runs (night shift, triggers) and only label a manual one
// done-with-gaps. A person may open a held PR anyway with a reason, which is logged as proof.override. Every hold message starts with "Proof:".
// autoVerify says when Verify should start by itself: all checks pass at a clean commit, every changed file is in an auto zone, and no
// verdict or verifier exists for that commit yet. proveVerdict runs the proof checker (proof.ts) when a verifier's verdict comes in, saves
// the record and logs proof.checked. proofGate and afterPr wrap the draft PR: the hold or the logged override, then the label for gaps.
// proofSection is the Proof table and Gaps list for the PR body; proofSummary is the short form for the acceptance record.
import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readAutonomyFile, strictestMode } from "../../src/autonomy.ts";
import type { CheckRun } from "./checks.ts";
import { checkProof, gateReplay, parseProof, type Checked, type RunLog } from "./proof.ts";
import type { Criteria } from "./criteria.ts";
import type { Hub } from "./hub.ts";
import type { Log } from "./log.ts";
import type { RedGreen } from "./redgreen.ts";
import type { StoryRecord } from "./storyboard.ts";
import type { MutationResult } from "./mutation.ts";
import { changedFiles } from "./related.ts";
import type { Verdict, VerdictRecord } from "./verify.ts";

type ProofStatus = "proven" | "gaps" | "not proven";
export interface ProofRecord {
  commit: string;
  status: ProofStatus;
  verdict: Verdict;
  verifier: string;
  criteria: Checked[];
  redgreen?: Record<string, number>;
  mutation?: Pick<MutationResult, "files" | "low" | "error">;
  at: string;
}

export interface Verifying {
  commit: string;
  id: string;
  runs: RunLog;
  stop: () => void;
  done?: boolean;
  story?: (ref: string, tree: string) => Promise<StoryRecord | undefined>;
}
interface Proved {
  id: string;
  repo: string;
  criteria?: Criteria;
  redgreen?: Promise<RedGreen>;
  mutation?: Promise<MutationResult>;
  verifying?: Verifying;
  proof?: ProofRecord;
}
type Deps = { log: Log; hub: Hub };

const GAPS_LABEL = "done-with-gaps";

export function proofStatus(verdict: Verdict, criteria: Checked[]): ProofStatus {
  if (verdict !== "verified") return "not proven";
  return criteria.every((c) => c.status !== "gap") ? "proven" : "gaps";
}

export function makeRecord(commit: string, verdict: Verdict, verifier: string, criteria: Checked[], redgreen?: RedGreen): ProofRecord {
  const counts = redgreen?.tests.reduce<Record<string, number>>((n, t) => ({ ...n, [t.kind]: (n[t.kind] ?? 0) + 1 }), {});
  return { commit, status: proofStatus(verdict, criteria), verdict, verifier, criteria, ...(counts ? { redgreen: counts } : {}), at: new Date().toISOString() };
}

export function saveProof(repo: string, record: ProofRecord): string {
  const folder = join(repo, ".factory/results");
  mkdirSync(folder, { recursive: true });
  const path = join(folder, `${record.commit}-proof.json`);
  writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`);
  return path;
}

const gapsOf = (record: ProofRecord): Checked[] => record.criteria.filter((c) => c.status === "gap");

export function proofHold(record: ProofRecord | undefined, commit: string, auto: boolean): string | undefined {
  const short = commit.slice(0, 7);
  if (!record || record.commit !== commit) return `Proof: no Verify verdict for ${short} yet. Press Verify, or open it anyway with a reason`;
  if (record.status === "not proven") return `Proof: Verify said "${record.verdict}" at ${short}. Fix it and verify again, or open it anyway with a reason`;
  if (record.status === "gaps" && auto) {
    const list = gapsOf(record).map((c) => `${c.id} ${c.evidence.map((e) => e.note).join(", ")}`);
    return `Proof: gaps at ${short}: ${list.join("; ")}`;
  }
  return undefined;
}

export function autoVerify(repo: string, worktree: string, base: string, run: CheckRun, done: string | undefined): boolean {
  if (run.scope !== "full" || !run.ok || !run.clean || done === run.commit) return false;
  const files = changedFiles(worktree, base);
  return files.length > 0 && strictestMode(readAutonomyFile(repo), files).mode === "auto";
}

function labelPr(worktree: string, url: string, label = GAPS_LABEL): Promise<void> {
  const number = /\/pull\/(\d+)/.exec(url)?.[1];
  if (!number) return Promise.resolve();
  return new Promise((done, fail) =>
    execFile(
      "gh",
      ["api", `repos/{owner}/{repo}/issues/${number}/labels`, "-f", `labels[]=${label}`],
      { cwd: worktree, timeout: 15_000, windowsHide: true },
      (err) => (err ? fail(new Error(`could not add the ${label} label: ${err.message}`)) : done()),
    ),
  );
}

export async function proveVerdict(
  author: Proved,
  verifier: { id: string; reply: string; worktree: string },
  data: VerdictRecord,
  deps: Deps,
): Promise<ProofRecord | undefined> {
  const v = author.verifying;
  if (!v || v.id !== verifier.id || v.done) return undefined;
  v.done = true;
  v.stop();
  const redgreen = await author.redgreen;
  const folders = [verifier.worktree, join(author.repo, ".factory/wizard/evidence", author.id)];
  const inputs = { criteria: author.criteria ?? { list: [], bug: false }, lines: parseProof(verifier.reply), redgreen, runs: v.runs.runs(), folders };
  const story = v.story && ((ref: string) => v.story!(ref, verifier.worktree));
  const checked = await checkProof({ ...inputs, replay: gateReplay(author.repo, verifier.worktree), story });
  const mutation = await author.mutation;
  const record = {
    ...makeRecord(data.commit, data.verdict, verifier.id, checked, redgreen),
    ...(mutation ? { mutation: { files: mutation.files, low: mutation.low, error: mutation.error } } : {}),
  };
  saveProof(author.repo, record);
  author.proof = record;
  deps.log(author.id, "proof.checked", record);
  deps.hub.broadcast({ type: "proof.checked", session: author.id, data: record });
  return record;
}

const cell = (text: string) => text.replace(/[\\|]/g, "\\$&").replace(/\s+/g, " ").trim();
const said = (c: Checked) => c.evidence.map((e) => (e.kind === "gap" ? e.note : `${e.kind} \`${e.ref}\`: ${e.note}`)).join("; ");

export function proofSection(record: ProofRecord | undefined, commit: string, override?: string): string {
  if (!record || record.commit !== commit)
    return `## Proof\n\nNo proof for ${commit.slice(0, 7)}. A person opened it anyway. Reason: ${override ?? "none given"}`;
  const head = `## Proof\n\nProof at ${commit.slice(0, 7)}: **${record.status}**. Verify said "${record.verdict}". The Wizard checked each line itself.`;
  const rows = record.criteria.map((c) => `| ${c.id} ${cell(c.text)} | ${c.status} | ${cell(said(c))} |`);
  const table = ["| Criterion | Status | Proof |", "| --- | --- | --- |", ...rows].join("\n");
  const gaps = gapsOf(record).map((c) => `- ${c.id} ${c.text}: ${said(c)}`);
  const kinds = Object.entries(record.redgreen ?? {}).map(([k, n]) => `${n} ${k}`);
  const mutants = (record.mutation?.files ?? []).map((f) => `${f.file} ${f.score}%${record.mutation!.low.includes(f.file) ? " (low)" : ""}`);
  return [
    head,
    table,
    kinds.length > 0 ? `Tests on the base commit: ${kinds.join(", ")}.` : "",
    mutants.length > 0 ? `Mutation score on changed files: ${mutants.join(", ")}.` : "",
    gaps.length > 0 ? `### Gaps\n\n${gaps.join("\n")}` : "",
    override ? `Opened anyway by a person. Reason: ${override}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function proofSummary(record: ProofRecord | undefined, commit: string): object {
  if (!record || record.commit !== commit) return { status: "not proven", current: false };
  return { status: record.status, current: true, gaps: gapsOf(record).map((c) => c.id), criteria: record.criteria.length };
}

export function proofGate(s: Proved, commit: string, reason: string | undefined, log: Log): void {
  const hold = proofHold(s.proof, commit, false);
  if (!hold) return;
  if (!reason?.trim()) throw new Error(hold);
  log(s.id, "proof.override", { commit, hold, reason: reason.trim(), by: "human" }, { actor: "human" });
}

export async function afterPr(s: Proved & { worktree: string }, commit: string, url: string): Promise<void> {
  if (s.proof?.commit === commit && s.proof.status === "gaps") await labelPr(s.worktree, url);
}
