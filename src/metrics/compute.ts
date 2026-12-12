// Factory metrics from local data only: the Wizard event logs in .factory/wizard/ and the git history. Each measure from docs/metrics.md
// that needs data from GitHub is listed with no value, so people see what is missing rather than a made-up number. Autonomy advice per zone is in advice.ts.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { FactoryEvent } from "../events/history.js";
import { latencyMeasures } from "./latency.js";
import { autonomyAdvice, type ZoneAdvice } from "./advice.js";

export interface Measure {
  name: string;
  value: string;
  detail: string;
}

export interface ZoneCost {
  zone: string;
  threads: number;
  tokens: number;
  minutes: number;
}

export interface Metrics {
  threads: number;
  measures: Measure[];
  zones: ZoneCost[];
  advice: ZoneAdvice[];
}

const percent = (part: number, whole: number) => (whole === 0 ? "no data" : `${Math.round((part / whole) * 100)}%`);
const minutes = (seconds: number) => `${Math.round(seconds / 60)} min`;
const data = (e: FactoryEvent) => (e.data ?? {}) as Record<string, unknown>;

export function timeInStates(events: FactoryEvent[]): Record<string, number> {
  const totals: Record<string, number> = {};
  const bySession = new Map<string, FactoryEvent[]>();
  for (const e of events) if (e.type === "thread.state") bySession.set(e.session, [...(bySession.get(e.session) ?? []), e]);
  for (const list of bySession.values()) {
    const sorted = [...list].sort((a, b) => a.at.localeCompare(b.at));
    sorted.slice(0, -1).forEach((e, i) => {
      const state = String(data(e).state);
      totals[state] = (totals[state] ?? 0) + (Date.parse(sorted[i + 1].at) - Date.parse(e.at)) / 1000;
    });
  }
  for (const e of events) if (e.type === "thread.dequeued") totals.queued = (totals.queued ?? 0) + Number(data(e).seconds ?? 0);
  return totals;
}

export function zoneCosts(events: FactoryEvent[]): ZoneCost[] {
  const zones = new Map<string, Set<string>>();
  const spend = new Map<string, { tokens: number; seconds: number }>();
  for (const e of events) {
    if (e.zone && e.session !== "git") zones.set(e.zone, (zones.get(e.zone) ?? new Set()).add(e.session));
    if (e.type !== "agent.usage") continue;
    const d = data(e);
    const s = spend.get(e.session) ?? { tokens: 0, seconds: 0 };
    spend.set(e.session, { tokens: s.tokens + Number((d.tokens as { total?: number } | undefined)?.total ?? 0), seconds: s.seconds + Number(d.seconds ?? 0) });
  }
  return [...zones.entries()]
    .map(([zone, sessions]) => {
      const total = [...sessions].reduce((sum, id) => ({ tokens: sum.tokens + (spend.get(id)?.tokens ?? 0), seconds: sum.seconds + (spend.get(id)?.seconds ?? 0) }), { tokens: 0, seconds: 0 });
      return { zone, threads: sessions.size, tokens: total.tokens, minutes: Math.round(total.seconds / 60) };
    })
    .sort((a, b) => a.zone.localeCompare(b.zone));
}

export function revertRate(repo: string): Measure {
  const log = (args: string[]) => execFileSync("git", ["-C", repo, "log", "--format=%s%x00%b%x01", ...args], { encoding: "utf8" }).split("\x01").filter((c) => c.trim());
  const merged = log(["--merges"]).filter((c) => /^Merge pull request #/.test(c.trim())).length;
  const reverted = log(["--no-merges"]).filter((c) => /This reverts commit [0-9a-f]{7,}/.test(c)).length;
  return { name: "Revert rate", value: percent(reverted, merged), detail: `${reverted} reverts, ${merged} merged pull requests (git)` };
}

export function rulesWithChecks(repo: string): Measure {
  const dir = join(repo, "rules");
  const rows = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith(".md"))
        .flatMap((f) => readFileSync(join(dir, f), "utf8").split("\n"))
        .filter((l) => /^\|/.test(l) && !/^\|\s*(Rule|-)/.test(l))
        .map((l) => l.split("|").at(-2)?.trim() ?? "")
    : [];
  const checked = rows.filter((by) => by && !/^review/i.test(by)).length;
  return { name: "Rules turned into checks", value: percent(checked, rows.length), detail: `${checked} of ${rows.length} rules have an automated check` };
}

export function computeMetrics(events: FactoryEvent[], repo = ".", approvals?: Map<number, boolean>): Metrics {
  const threads = new Set(events.filter((e) => e.type === "session.started").map((e) => e.session)).size;
  const decisions = events.filter((e) => e.type === "proposal.decision");
  const approved = decisions.filter((e) => data(e).status === "approved").length;
  const checks = events.filter((e) => e.type === "checks");
  const failed = checks.filter((e) => data(e).ok === false).length;
  const states = timeInStates(events);
  const usage = events.filter((e) => e.type === "agent.usage");
  const tokens = usage.reduce((sum, e) => sum + Number((data(e).tokens as { total?: number } | undefined)?.total ?? 0), 0);
  const seconds = usage.reduce((sum, e) => sum + Number(data(e).seconds ?? 0), 0);
  const perThread = (n: number) => (threads === 0 ? "no data" : String(Math.round(n / threads)));
  const github = (name: string) => ({ name, value: "needs GitHub", detail: "not computed from local data yet" });
  return {
    threads,
    measures: [
      { name: "Proposal approval rate", value: percent(approved, decisions.length), detail: `${approved} of ${decisions.length} proposal decisions` },
      { name: "Check failure rate", value: percent(failed, checks.length), detail: `${failed} of ${checks.length} check runs failed` },
      { name: "Waiting for a person", value: minutes(states.waiting ?? 0), detail: "total time threads waited for an answer" },
      ...latencyMeasures(events),
      { name: "Blocked", value: minutes(states.blocked ?? 0), detail: "total time threads were blocked" },
      { name: "Queued", value: minutes(states.queued ?? 0), detail: "total time threads waited for a free slot" },
      { name: "Tokens per thread", value: perThread(tokens), detail: `${tokens} tokens over ${threads} threads, when the agent reports them` },
      { name: "Agent time per thread", value: threads === 0 ? "no data" : minutes(seconds / threads), detail: `${minutes(seconds)} of agent turns in all` },
      revertRate(repo),
      rulesWithChecks(repo),
      github("Merge approval rate"),
      github("Lead time"),
    ],
    zones: zoneCosts(events),
    advice: autonomyAdvice(repo, approvals),
  };
}

export function formatMetrics(m: Metrics): string {
  const width = Math.max(...m.measures.map((x) => x.name.length));
  const lines = [`Factory metrics from ${m.threads} Wizard threads and the git history`, ""];
  for (const x of m.measures) lines.push(`${x.name.padEnd(width)}  ${x.value.padEnd(12)}  ${x.detail}`);
  if (m.zones.length > 0) {
    lines.push("", "Cost per zone (threads that touched it)");
    for (const z of m.zones) lines.push(`${z.zone.padEnd(width)}  ${String(z.threads).padEnd(3)} threads  ${z.tokens} tokens  ${z.minutes} min`);
  }
  if (m.advice.length > 0) {
    lines.push("", "Autonomy advice per zone (decision ADR-0005)");
    for (const a of m.advice) lines.push(`${a.zone.padEnd(width)}  ${a.mode.padEnd(6)}  ${a.advice.padEnd(14)}  ${a.merged} agent PRs, ${a.reverted} reverted, approval ${a.approval}: ${a.reason}`);
  }
  return lines.join("\n");
}
