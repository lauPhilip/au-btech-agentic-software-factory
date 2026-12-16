// Gate for issue triggers (ADR-0006): decides, before any agent reads an issue, whether a trigger may act on it. The author needs write
// (or triage) access, checked with GitHub's permission API, or a person with triage access added the trigger's label. An issue is handled
// once: edits never restart it. Each trigger has a daily limit, and the factory/STOP file stops all. A trigger pauses itself after two Verify
// rejects in a row from its threads, or a revert of one of its pull requests. trustStage says how far a zone has come: low trust, high
// trust (Verify accepted 8 of the last 10 threads, and their proof had no gaps) or factory (high trust and the zone is auto). Only the factory stage lets a trigger start.
import type { FactoryEvent } from "../../src/events/history.ts";
import type { Mode } from "./gate.ts";
import type { PolledIssue } from "./poll.ts";
import type { Trigger } from "./triggers.ts";

export type Permission = "admin" | "maintain" | "write" | "triage" | "read" | "none";
export type Stage = "low" | "high" | "factory";
export type Admit = { ok: true; via: string } | { ok: false; reason: string };

export interface AdmitDeps {
  permission(login: string): Promise<Permission>;
  labeler(issue: number, label: string): Promise<string | undefined>;
  events(): FactoryEvent[];
  stopped(): string | undefined;
  now(): Date;
}

const RANK: Record<Permission, number> = { none: 0, read: 1, triage: 2, write: 3, maintain: 4, admin: 5 };
const TRUST_WINDOW = 10;
const TRUST_PASS = 8;

const data = (e: FactoryEvent) => (e.data ?? {}) as Record<string, unknown>;
const fired = (events: FactoryEvent[]) => events.filter((e) => e.type === "trigger.fired");

function sessionsOf(trigger: string, events: FactoryEvent[]): Set<string> {
  return new Set(
    fired(events)
      .filter((e) => data(e).trigger === trigger && typeof data(e).session === "string")
      .map((e) => String(data(e).session)),
  );
}

export function paused(trigger: string, events: FactoryEvent[]): string | undefined {
  const mine = sessionsOf(trigger, events);
  const verdicts = events
    .filter((e) => e.type === "verify.verdict" && mine.has(e.session))
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-2);
  if (verdicts.length === 2 && verdicts.every((e) => data(e).verdict !== "verified")) return "two Verify rejects in a row";
  const prs = new Set(events.filter((e) => e.type === "pr.opened" && mine.has(e.session)).map((e) => Number(/\/pull\/(\d+)/.exec(String(data(e).url))?.[1])));
  const revert = events.find((e) => e.type === "change.reverted" && prs.has(Number(data(e).pr)));
  return revert ? `pull request #${String(data(revert).pr)} was reverted` : undefined;
}

export function lastVerdicts(events: FactoryEvent[]): { at: string; ok: boolean }[] {
  const unproven = new Set(
    events.filter((e) => e.type === "proof.checked" && data(e).status !== "proven").map((e) => `${e.session}@${String(data(e).commit)}`),
  );
  return events
    .filter((e) => e.type === "verify.verdict")
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-TRUST_WINDOW)
    .map((e) => ({ at: e.at, ok: data(e).verdict === "verified" && !unproven.has(`${e.session}@${String(data(e).commit)}`) }));
}

export function trustStage(events: FactoryEvent[], mode: Mode | undefined): Stage {
  const last = lastVerdicts(events);
  const high = last.length === TRUST_WINDOW && last.filter((v) => v.ok).length >= TRUST_PASS;
  return !high ? "low" : mode === "auto" ? "factory" : "high";
}

export function blockedZone(zones: string[], modes: Record<string, Mode>, events: FactoryEvent[]): string | undefined {
  if (zones.length === 0) return "Classify named no zones";
  const zone = zones.find((z) => trustStage(events, modes[z]) !== "factory");
  return zone ? `zone ${zone} is at the ${trustStage(events, modes[zone])} trust stage, not factory` : undefined;
}

function startOfDay(now: Date): string {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
}

async function who(issue: PolledIssue, trigger: Trigger, deps: AdmitDeps): Promise<Admit> {
  const need = trigger.from === "triage" ? RANK.triage : RANK.write;
  if (trigger.from !== "label" && RANK[await deps.permission(issue.author)] >= need) return { ok: true, via: `${issue.author} has ${trigger.from} access` };
  if (issue.labels.includes(trigger.label)) {
    const by = await deps.labeler(issue.number, trigger.label);
    if (by && RANK[await deps.permission(by)] >= RANK.triage) return { ok: true, via: `${by} added the ${trigger.label} label` };
  }
  return {
    ok: false,
    reason:
      trigger.from === "label"
        ? `no teammate added the ${trigger.label} label`
        : `${issue.author} has no ${trigger.from} access and no teammate added the ${trigger.label} label`,
  };
}

export async function admit(issue: PolledIssue, trigger: Trigger, since: string, deps: AdmitDeps): Promise<Admit> {
  const events = deps.events();
  const stop = deps.stopped();
  if (!trigger.enabled) return { ok: false, reason: "trigger is off" };
  if (stop) return { ok: false, reason: stop };
  if (fired(events).some((e) => data(e).issue === issue.number)) return { ok: false, reason: "already handled; edits do not restart it" };
  if (trigger.on === "issue.opened" && issue.created <= since) return { ok: false, reason: "not new since the last look" };
  if (trigger.on === "issue.labeled" && !issue.labels.includes(trigger.label)) return { ok: false, reason: `no ${trigger.label} label` };
  const pause = paused(trigger.name, events);
  if (pause) return { ok: false, reason: `trigger paused: ${pause}` };
  const today = fired(events).filter((e) => data(e).trigger === trigger.name && e.at >= startOfDay(deps.now())).length;
  if (today >= trigger.maxADay) return { ok: false, reason: `limit of ${trigger.maxADay} a day` };
  return who(issue, trigger, deps);
}
