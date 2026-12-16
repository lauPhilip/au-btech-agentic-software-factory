// Issue triggers for the Wizard (ADR-0006): each trigger says when the factory acts (a new issue, a label added, or a nightly window), whose
// issues count (write access, triage access, or anyone once a teammate adds the label), what it does (classify only, or start a thread)
// and how far a thread goes (stop after Verify, or a draft PR plus up to review_rounds review rounds). Read from `triggers:` in
// factory/wizard.yaml. The old `night_shift` block still loads as a schedule trigger named Night, so existing setups keep working.
// A tool job (ADR-0008) is a trigger with on: every and then: tool: every `minutes` (5 or more) it calls one connector tool with `args`, no agent.
// A tool job can open a GitHub issue (specs/job-issues): `issue` says when (paused, failed, or a result that matches `issue_match`),
// `issue_label` adds a label, and `issue_output: false` keeps the result text out of the issue.
import type { NightConfig } from "./night.ts";

const ONS = ["issue.opened", "issue.labeled", "schedule", "every"] as const;
const FROMS = ["write", "triage", "label"] as const;
const THENS = ["classify", "start", "tool"] as const;
const STOPS = ["verify", "review"] as const;
const WHENS = ["paused", "failed", "match"] as const;

interface JobIssue {
  when: (typeof WHENS)[number];
  match?: string;
  label?: string;
  output: boolean;
}

export interface Trigger {
  name: string;
  enabled: boolean;
  on: (typeof ONS)[number];
  from: (typeof FROMS)[number];
  label: string;
  then: (typeof THENS)[number];
  maxADay: number;
  stopAt: (typeof STOPS)[number];
  reviewRounds: number;
  start?: string;
  end?: string;
  minutes?: number;
  tool?: string;
  args?: Record<string, unknown>;
  issue?: JobIssue;
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const DEFAULT_TRIGGER: Omit<Trigger, "name" | "on"> = {
  enabled: false,
  from: "write",
  label: "factory",
  then: "start",
  maxADay: 5,
  stopAt: "review",
  reviewRounds: 3,
};

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T, key: string, name: string): T {
  if (value === undefined) return fallback;
  if (!allowed.includes(value as T)) throw new Error(`trigger "${name}": ${key} is one of ${allowed.join(", ")}`);
  return value as T;
}

function count(value: unknown, fallback: number, key: string, name: string): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Error(`trigger "${name}": ${key} is a whole number of 1 or more`);
  return n;
}

function readTrigger(raw: unknown, index: number): Trigger {
  const r = (raw ?? {}) as Record<string, unknown>;
  const name = typeof r.name === "string" && r.name.trim() ? r.name.trim() : `Trigger ${index + 1}`;
  const on = pick(r.on, ONS, "issue.opened", "on", name);
  const trigger: Trigger = {
    name,
    enabled: r.enabled !== false,
    on,
    from: pick(r.from, FROMS, DEFAULT_TRIGGER.from, "from", name),
    label: typeof r.label === "string" && r.label.trim() ? r.label.trim() : DEFAULT_TRIGGER.label,
    then: pick(r.then, THENS, DEFAULT_TRIGGER.then, "then", name),
    maxADay: count(r.max_a_day, DEFAULT_TRIGGER.maxADay, "max_a_day", name),
    stopAt: pick(r.stop_at, STOPS, DEFAULT_TRIGGER.stopAt, "stop_at", name),
    reviewRounds: count(r.review_rounds, DEFAULT_TRIGGER.reviewRounds, "review_rounds", name),
  };
  if (on === "every" || trigger.then === "tool") return toolJob(r, trigger);
  if (on !== "schedule") return trigger;
  const start = String(r.start ?? "22:00");
  const end = String(r.end ?? "06:00");
  if (!TIME.test(start) || !TIME.test(end)) throw new Error(`trigger "${name}": start and end are times like 22:00`);
  return { ...trigger, start, end };
}

const TOOL = /^[a-z0-9-]+\/[a-z0-9_]+$/;

function toolJob(r: Record<string, unknown>, trigger: Trigger): Trigger {
  const { name } = trigger;
  if (trigger.on !== "every" || trigger.then !== "tool") throw new Error(`trigger "${name}": a tool job has on: every and then: tool`);
  const minutes = count(r.minutes, 60, "minutes", name);
  if (minutes < 5) throw new Error(`trigger "${name}": minutes is 5 or more`);
  if (typeof r.tool !== "string" || !TOOL.test(r.tool)) throw new Error(`trigger "${name}": tool is <connector>/<tool>, like erp/erp_stock_level`);
  const args = r.args ?? {};
  if (typeof args !== "object" || Array.isArray(args)) throw new Error(`trigger "${name}": args is a map of inputs`);
  const issue = jobIssue(r, name);
  return { ...trigger, minutes, tool: r.tool, args: args as Record<string, unknown>, ...(issue ? { issue } : {}) };
}

const LABEL = /^[\w .:/-]{1,50}$/;

function jobIssue(r: Record<string, unknown>, name: string): JobIssue | undefined {
  if (r.issue === undefined || r.issue === false || r.issue === "off") return undefined;
  const when = pick(r.issue, WHENS, "paused", "issue", name);
  const issue: JobIssue = { when, output: r.issue_output !== false };
  if (when === "match") {
    if (typeof r.issue_match !== "string" || !r.issue_match) throw new Error(`trigger "${name}": issue: match needs issue_match, a pattern`);
    try {
      new RegExp(r.issue_match);
    } catch {
      throw new Error(`trigger "${name}": issue_match is not a valid pattern`);
    }
    issue.match = r.issue_match;
  }
  if (r.issue_label !== undefined) {
    if (typeof r.issue_label !== "string" || !LABEL.test(r.issue_label)) throw new Error(`trigger "${name}": issue_label is a short label name`);
    issue.label = r.issue_label;
  }
  return issue;
}

function nightTrigger(night: NightConfig): Trigger {
  return {
    ...DEFAULT_TRIGGER,
    name: "Night",
    on: "schedule",
    enabled: night.enabled,
    maxADay: night.maxIssues,
    stopAt: "verify",
    start: night.start,
    end: night.end,
  };
}

export function readTriggers(raw: unknown, night: NightConfig): Trigger[] {
  if (raw !== undefined && !Array.isArray(raw)) throw new Error("triggers in factory/wizard.yaml is a list");
  const list = ((raw ?? []) as unknown[]).map(readTrigger);
  const names = new Set<string>();
  for (const t of list) {
    if (names.has(t.name)) throw new Error(`two triggers are named "${t.name}"`);
    names.add(t.name);
  }
  return list.some((t) => t.on === "schedule") ? list : [...list, nightTrigger(night)];
}
