// Reads autonomy changes and decision records from git history as factory events (schema 1), so the study sees when and how autonomy was reconfigured.
// Each change to a zone's level in factory/autonomy.yaml becomes autonomy.changed; each new file in factory/decisions/ becomes decision.recorded.
import { execFileSync } from "node:child_process";
import { parse } from "yaml";

export interface FactoryEvent {
  schema: 1;
  at: string;
  session: string;
  type: string;
  actor: "human" | "agent" | "gate" | "config" | "wizard";
  source?: string;
  on_behalf_of?: string;
  zone?: string;
  level?: number;
  repo?: string;
  data?: unknown;
}

type Commit = { sha: string; at: string; author: string };

const AGENT = /claude|copilot|codex|\[bot\]|dependabot/i;

function git(repo: string, args: string[]): string {
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" });
}

function commits(repo: string, args: string[]): Commit[] {
  return git(repo, ["log", "--reverse", "--format=%H%x09%aI%x09%an", ...args])
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [sha, at, author] = line.split("\t");
      return { sha, at, author };
    });
}

function levels(repo: string, sha: string, path: string): Map<string, number> {
  const map = parse(git(repo, ["show", `${sha}:${path}`])) as { zones?: { name: string; level: number }[] } | null;
  return new Map((map?.zones ?? []).map((z) => [z.name, z.level]));
}

function base(c: Commit, type: string): FactoryEvent {
  return { schema: 1, at: c.at, session: "git", type, actor: AGENT.test(c.author) ? "agent" : "human", source: `commit ${c.sha.slice(0, 7)}`, on_behalf_of: c.author };
}

export function autonomyHistory(repo = ".", path = "factory/autonomy.yaml"): FactoryEvent[] {
  const events: FactoryEvent[] = [];
  let before = new Map<string, number>();
  for (const c of commits(repo, ["--diff-filter=AM", "--", path])) {
    const after = levels(repo, c.sha, path);
    for (const [zone, level] of after) {
      if (before.get(zone) !== level) events.push({ ...base(c, "autonomy.changed"), zone, level, data: { from: before.get(zone) ?? null, to: level } });
    }
    before = after;
  }
  return events;
}

export function decisionHistory(repo = ".", dir = "factory/decisions/"): FactoryEvent[] {
  return git(repo, ["log", "--reverse", "--diff-filter=A", "--name-only", "--format=%x00%H%x09%aI%x09%an", "--", dir])
    .split("\0")
    .filter((block) => block.trim())
    .flatMap((block) => {
      const [head, ...files] = block.trim().split("\n").filter(Boolean);
      const [sha, at, author] = head.split("\t");
      return files.map((path) => ({ ...base({ sha, at, author }, "decision.recorded"), data: { path } }));
    });
}
