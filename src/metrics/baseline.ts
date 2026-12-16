// Baseline from before the factory: `factory metrics --before <date>` reads the git history only, so a pilot can compare the same numbers
// for the weeks before the factory was adopted and the weeks since. Pull requests are merge commits ("Merge pull request #N") and squash
// commits ending in "(#N)". Lead time runs from a change's first commit to its merge; size is lines added plus removed; reverts are
// commits that say "This reverts commit". No GitHub calls, so it works on any clone with full history.
import { execFileSync } from "node:child_process";
import { duration, median } from "./latency.js";

interface Change {
  pr: number;
  merged: number;
  first: number;
  lines: number;
}

export interface Period {
  from: string;
  to: string;
  weeks: number;
  merged: number;
  perWeek: string;
  leadTime: string;
  size: string;
  reverts: number;
  revertRate: string;
}

const DAY = 86_400;
const git = (repo: string, args: string[]) =>
  execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64_000_000 });
const lines = (stat: string) => [...stat.matchAll(/(\d+) (?:insertion|deletion)/g)].reduce((n, m) => n + Number(m[1]), 0);

function changes(repo: string): { changes: Change[]; reverts: number[] } {
  const log = git(repo, ["log", "--first-parent", "--format=%H%x09%P%x09%at%x09%ct%x09%s"]).split("\n").filter(Boolean);
  const out: Change[] = [];
  const reverts: number[] = [];
  for (const line of log) {
    const [sha, parents, authored, committed, subject] = line.split("\t");
    const merge = /^Merge pull request #(\d+)/.exec(subject);
    const squash = /\(#(\d+)\)$/.exec(subject);
    if (/^Revert "/.test(subject)) reverts.push(Number(committed));
    if (merge && parents.includes(" ")) {
      const firsts = git(repo, ["log", "--format=%at", `${sha}^1..${sha}^2`])
        .split("\n")
        .filter(Boolean)
        .map(Number);
      out.push({
        pr: Number(merge[1]),
        merged: Number(committed),
        first: Math.min(Number(committed), ...firsts),
        lines: lines(git(repo, ["diff", "--shortstat", `${sha}^1`, sha])),
      });
    } else if (squash) {
      out.push({
        pr: Number(squash[1]),
        merged: Number(committed),
        first: Number(authored),
        lines: lines(git(repo, ["show", "--shortstat", "--format=", sha])),
      });
    }
  }
  return { changes: out, reverts };
}

const day = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);

function period(all: Change[], reverts: number[], from: number, to: number): Period {
  const mine = all.filter((c) => c.merged >= from && c.merged < to);
  const back = reverts.filter((t) => t >= from && t < to).length;
  const weeks = Math.max(1, Math.round((to - from) / (7 * DAY)));
  const lead = median(mine.map((c) => c.merged - c.first));
  const size = median(mine.map((c) => c.lines));
  return {
    from: day(from),
    to: day(to - 1),
    weeks,
    merged: mine.length,
    perWeek: (mine.length / weeks).toFixed(1),
    leadTime: lead === undefined ? "no data" : duration(lead),
    size: size === undefined ? "no data" : `${Math.round(size)} lines`,
    reverts: back,
    revertRate: mine.length === 0 ? "no data" : `${Math.round((back / mine.length) * 100)}%`,
  };
}

export function baseline(repo: string, before: string, days = 90, now = Date.now() / 1000): { before: Period; after: Period } {
  const cut = Date.parse(`${before}T00:00:00Z`) / 1000;
  if (!Number.isFinite(cut)) throw new Error(`--before needs a date like 2026-09-01, not "${before}"`);
  const { changes: all, reverts } = changes(repo);
  return { before: period(all, reverts, cut - days * DAY, cut), after: period(all, reverts, cut, Math.max(cut + DAY, now)) };
}

export function formatBaseline(b: { before: Period; after: Period }): string {
  const rows: [string, keyof Period][] = [
    ["Pull requests merged", "merged"],
    ["Per week", "perWeek"],
    ["Median lead time", "leadTime"],
    ["Median size", "size"],
    ["Reverts", "reverts"],
    ["Revert rate", "revertRate"],
  ];
  const head = `${"".padEnd(22)}${`Before (${b.before.from} to ${b.before.to})`.padEnd(38)}Since (${b.after.from} to ${b.after.to})`;
  return [head, ...rows.map(([name, key]) => `${name.padEnd(22)}${String(b.before[key]).padEnd(38)}${b.after[key]}`)].join("\n");
}
