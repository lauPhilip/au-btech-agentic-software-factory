// Decision latency from the Wizard event log: how long work waited for each kind of human decision, and how many hand-offs to a person each thread had.
// Kinds: permission (a question to a person until the answer), proposal (the agent's last turn until a person approves or rejects), blocked (a repair
// stop or budget pause until a person sends a follow-up or adds budget) and stop (Stop all or factory/STOP until Resume). Medians, so one long night does not hide the rest.
import type { FactoryEvent } from "../events/history.js";
import type { Measure } from "./compute.js";

export interface Wait {
  kind: "permission" | "proposal" | "blocked" | "stop";
  seconds: number[];
}

const data = (e: FactoryEvent) => (e.data ?? {}) as Record<string, unknown>;
const gap = (from: FactoryEvent, to: FactoryEvent) => Math.max(0, (Date.parse(to.at) - Date.parse(from.at)) / 1000);
const HUMAN = ["proposal.decision", "budget.added", "session.prompt"];

export function decisionWaits(events: FactoryEvent[]): Wait[] {
  const waits: Wait[] = [{ kind: "permission", seconds: [] }, { kind: "proposal", seconds: [] }, { kind: "blocked", seconds: [] }, { kind: "stop", seconds: [] }];
  const add = (kind: Wait["kind"], s: number) => waits.find((w) => w.kind === kind)?.seconds.push(s);
  const bySession = new Map<string, FactoryEvent[]>();
  for (const e of events) bySession.set(e.session, [...(bySession.get(e.session) ?? []), e]);
  for (const list of bySession.values()) {
    const sorted = [...list].sort((a, b) => a.at.localeCompare(b.at));
    const asked = new Map<string, FactoryEvent>();
    let lastStop: FactoryEvent | undefined;
    let blocked: FactoryEvent | undefined;
    let stopped: FactoryEvent | undefined;
    for (const e of sorted) {
      if (e.type === "permission.request") asked.set(String(data(e).id), e);
      if (e.type === "permission.answer" && data(e).by === "human" && asked.has(String(data(e).id))) add("permission", gap(asked.get(String(data(e).id)) as FactoryEvent, e));
      if (e.type === "agent.stop") lastStop = e;
      if (e.type === "proposal.decision" && lastStop) add("proposal", gap(lastStop, e));
      if (e.type === "repair.stop" || e.type === "budget.hit") blocked ??= e;
      if ((e.type === "session.prompt" || e.type === "budget.added") && blocked) {
        add("blocked", gap(blocked, e));
        blocked = undefined;
      }
      if (e.type === "factory.stopped") stopped ??= e;
      if (e.type === "factory.resumed" && stopped) {
        add("stop", gap(stopped, e));
        stopped = undefined;
      }
    }
  }
  return waits;
}

export function handoffsPerThread(events: FactoryEvent[]): number | undefined {
  const threads = new Set(events.filter((e) => e.type === "session.started").map((e) => e.session));
  if (threads.size === 0) return undefined;
  const handoffs = events.filter((e) => threads.has(e.session) && (HUMAN.includes(e.type) || (e.type === "permission.answer" && data(e).by === "human"))).length;
  return Math.round((handoffs / threads.size) * 10) / 10;
}

export function median(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function duration(seconds: number): string {
  if (seconds < 90) return `${Math.round(seconds)} s`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
  return `${Math.round(seconds / 360) / 10} h`;
}

const LABEL: Record<Wait["kind"], string> = { permission: "a permission answer", proposal: "a proposal decision", blocked: "a person after a block", stop: "Resume after a stop" };

export function latencyMeasures(events: FactoryEvent[]): Measure[] {
  const waits = decisionWaits(events).map((w) => {
    const m = median(w.seconds);
    return { name: `Wait for ${LABEL[w.kind]}`, value: m === undefined ? "no data" : duration(m), detail: `median of ${w.seconds.length} (${w.kind})` };
  });
  const handoffs = handoffsPerThread(events);
  return [...waits, { name: "Hand-offs per thread", value: handoffs === undefined ? "no data" : String(handoffs), detail: "times a thread needed a person: answers, decisions, follow-ups, budget" }];
}
