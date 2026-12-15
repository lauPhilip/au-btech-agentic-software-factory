// Autonomy advice per zone, from decision ADR-0005: a manual zone may switch to auto after 20 merged agent pull requests in it, with a merge
// approval rate of at least 90% and no revert; a revert among an auto zone's recent agent pull requests says it should go back to manual. Pull requests and reverts come
// from git; approval (merged without requested changes) only from GitHub, when asked. It only advises: a person records the decision.
// One git log lists every merge with its files, so a long history costs one call, not two per merge.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, matchesGlob } from "node:path";
import { parse } from "yaml";
import { revertHistory, type Gh } from "../events/followup.js";
import { modeOf, type AutonomyZone, type Mode } from "../autonomy.js";

export const MIN_PRS = 20;
export const MIN_APPROVAL = 0.9;
const AGENT = /claude|copilot|codex|gemini|\[bot\]/i;

export interface ZoneAdvice {
  zone: string;
  mode: Mode | "closed";
  merged: number;
  reverted: number;
  approval: string;
  advice: "switch to auto" | "keep" | "back to manual";
  reason: string;
}

const git = (repo: string, args: string[]) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

export function agentPulls(repo: string, prefix = "wizard/"): { pr: number; files: string[] }[] {
  const merges = git(repo, ["log", "--merges", "--diff-merges=first-parent", "--name-only", "--format=%x01%H%x09%s"]).split("\x01").filter(Boolean);
  return merges.flatMap((chunk) => {
    const [head, ...files] = chunk.split("\n").filter(Boolean);
    const [sha, subject] = head.split("\t");
    const m = /^Merge pull request #(\d+) from [^/\s]+\/(\S+)/.exec(subject);
    if (!m) return [];
    if (!m[2].startsWith(prefix) && !AGENT.test(git(repo, ["log", "--format=%an %ae", `${sha}^1..${sha}^2`]))) return [];
    return [{ pr: Number(m[1]), files }];
  });
}

export function approvalsFrom(gh: Gh, pulls: number[]): Map<number, boolean> {
  return new Map(pulls.map((n) => [n, !(gh(`pulls/${n}/reviews?per_page=100`) as { state: string }[]).some((r) => r.state === "CHANGES_REQUESTED")]));
}

export function autonomyAdvice(repo = ".", approvals?: Map<number, boolean>): ZoneAdvice[] {
  const path = join(repo, "factory/autonomy.yaml");
  if (!existsSync(path)) return [];
  const map = parse(readFileSync(path, "utf8")) as { zones?: AutonomyZone[] };
  const wizard = existsSync(join(repo, "factory/wizard.yaml")) ? (parse(readFileSync(join(repo, "factory/wizard.yaml"), "utf8")) ?? {}) : {};
  const pulls = agentPulls(repo, String(wizard.branch_prefix ?? "wizard/"));
  const reverted = new Set(
    revertHistory(repo)
      .map((e) => Number((e.data as { pr?: number }).pr))
      .filter(Boolean),
  );
  return (map.zones ?? []).map((z) => {
    const mine = pulls.filter((p) => p.files.some((f) => (z.paths ?? []).some((g) => matchesGlob(f, g))));
    const recent = mine.slice(0, MIN_PRS);
    const reverts = recent.filter((p) => reverted.has(p.pr)).length;
    const known = approvals ? recent.filter((p) => approvals.has(p.pr)) : [];
    const rate = known.length === 0 ? undefined : known.filter((p) => approvals!.get(p.pr)).length / known.length;
    const approval = rate === undefined ? "needs GitHub" : `${Math.round(rate * 100)}%`;
    const mode = z.closed ? ("closed" as const) : modeOf(z);
    const base = { zone: z.name, mode, merged: mine.length, reverted: reverts, approval };
    if (mode === "closed") return { ...base, advice: "keep" as const, reason: "closed to agents" };
    if (reverts > 0)
      return {
        ...base,
        advice: mode === "auto" ? ("back to manual" as const) : ("keep" as const),
        reason: `${reverts} of its last ${recent.length} agent PRs were reverted`,
      };
    if (mode === "auto") return { ...base, advice: "keep" as const, reason: "already auto, no revert" };
    if (mine.length < MIN_PRS) return { ...base, advice: "keep" as const, reason: `${mine.length} of ${MIN_PRS} merged agent PRs so far` };
    if (rate === undefined) return { ...base, advice: "keep" as const, reason: "enough PRs; run factory metrics --github for the approval rate" };
    if (rate < MIN_APPROVAL) return { ...base, advice: "keep" as const, reason: `approval ${approval} is below ${MIN_APPROVAL * 100}%` };
    return {
      ...base,
      advice: "switch to auto" as const,
      reason: `${MIN_PRS}+ agent PRs, approval ${approval}, no revert: record a decision to switch to auto`,
    };
  });
}
