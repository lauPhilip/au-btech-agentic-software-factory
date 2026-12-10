// Follow-up after a merge: links reverts and reopened issues back to the change that caused them, so revert rate per zone is real.
// Reverts come from git ("This reverts commit <sha>"); the original PR is the first "Merge pull request #n" that brought the commit in, or a
// "(#n)" squash subject. Reopened issues come from GitHub through `gh api`, with the PR that closed them before. Both become factory events.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, matchesGlob } from "node:path";
import { parse } from "yaml";
import type { FactoryEvent } from "./history.js";

export type Gh = (path: string) => unknown;

type Zone = { name: string; paths: string[]; level: number };

const AGENT = /claude|copilot|codex|\[bot\]|dependabot/i;
const REVERTS = /This reverts commit ([0-9a-f]{7,40})/;

function git(repo: string, args: string[]): string {
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
}

export function strictestZone(repo: string, files: string[]): { zone: string; level: number } | undefined {
  const path = join(repo, "factory/autonomy.yaml");
  if (!existsSync(path) || files.length === 0) return undefined;
  const map = parse(readFileSync(path, "utf8")) as { default_level?: number; zones?: Zone[] };
  const each = files.map((f) => {
    const hits = (map.zones ?? []).filter((z) => (z.paths ?? []).some((p) => matchesGlob(f, p)));
    return hits.length === 0 ? { zone: "default", level: map.default_level ?? 1 } : hits.reduce((a, b) => (b.level < a.level ? b : a));
  });
  const low = each.reduce((a, b) => (b.level < a.level ? b : a));
  return { zone: "name" in low ? (low as Zone).name : low.zone, level: low.level };
}

export function pullRequestOf(repo: string, sha: string): number | undefined {
  const subject = git(repo, ["log", "-1", "--format=%s", sha]).trim();
  const own = /\(#(\d+)\)$/.exec(subject) ?? /^Merge pull request #(\d+)/.exec(subject);
  if (own) return Number(own[1]);
  for (const line of git(repo, ["log", "--merges", "--ancestry-path", "--reverse", "--format=%H %s", `${sha}..HEAD`]).split("\n")) {
    const m = /^(\S+) Merge pull request #(\d+)/.exec(line);
    if (!m) continue;
    try {
      git(repo, ["merge-base", "--is-ancestor", sha, `${m[1]}^2`]);
      return Number(m[2]);
    } catch {
      continue;
    }
  }
  return undefined;
}

function filesOf(repo: string, sha: string): string[] {
  const parents = git(repo, ["log", "-1", "--format=%P", sha]).trim().split(" ");
  const range = parents.length > 1 ? [`${sha}^1`, sha] : [`${sha}^`, sha];
  return git(repo, ["diff", "--name-only", ...range]).split("\n").filter(Boolean);
}

export function revertHistory(repo = "."): FactoryEvent[] {
  const log = git(repo, ["log", "--reverse", "--no-merges", "--format=%x00%H%x09%aI%x09%an%x09%B"]);
  return log.split("\0").filter((b) => b.trim()).flatMap((block) => {
    const [sha, at, author, body = ""] = block.split("\t");
    const target = REVERTS.exec(body)?.[1];
    if (!target) return [];
    let original: string;
    try {
      original = git(repo, ["rev-parse", "--verify", `${target}^{commit}`]).trim();
    } catch {
      return [];
    }
    const zone = strictestZone(repo, filesOf(repo, original));
    const pr = pullRequestOf(repo, original);
    const event: FactoryEvent = {
      schema: 1, at, session: "git", type: "change.reverted", actor: AGENT.test(author) ? "agent" : "human",
      source: `commit ${sha.slice(0, 7)}`, on_behalf_of: author, ...(zone ?? {}),
      data: { revert: sha, original, ...(pr ? { pr } : {}) },
    };
    return [event];
  });
}

type IssueEvent = { event: string; created_at: string; actor?: { login: string }; issue?: { number: number; pull_request?: unknown }; commit_id?: string | null };

export function reopenedIssues(repo: string, gh: Gh): FactoryEvent[] {
  const events = (gh("issues/events?per_page=100") as IssueEvent[]).filter((e) => e.event === "reopened" && e.issue && !e.issue.pull_request);
  return events.map((e): FactoryEvent => {
    const n = e.issue!.number;
    const closed = (gh(`issues/${n}/events?per_page=100`) as IssueEvent[])
      .filter((c) => c.event === "closed" && c.commit_id && Date.parse(c.created_at) < Date.parse(e.created_at))
      .at(-1);
    let pr: number | undefined;
    let zone: ReturnType<typeof strictestZone>;
    if (closed?.commit_id) {
      try {
        zone = strictestZone(repo, filesOf(repo, closed.commit_id));
        pr = pullRequestOf(repo, closed.commit_id);
      } catch {
        zone = undefined;
      }
    }
    return {
      schema: 1, at: e.created_at, session: "github", type: "issue.reopened", actor: "human",
      source: `issue #${n}`, on_behalf_of: e.actor?.login ?? "unknown", ...(zone ?? {}),
      data: { issue: n, ...(pr ? { pr } : {}), ...(closed?.commit_id ? { closed_by: closed.commit_id } : {}) },
    } satisfies FactoryEvent;
  });
}

export function ghApi(repo: string): Gh {
  const url = git(repo, ["remote", "get-url", "origin"]).trim();
  const slug = /github\.com[:/]([^/]+\/[^/.]+?)(\.git)?$/.exec(url)?.[1];
  if (!slug) throw new Error(`origin ${url} is not a GitHub repo`);
  return (path) => JSON.parse(execFileSync("gh", ["api", `repos/${slug}/${path}`], { encoding: "utf8" }));
}
