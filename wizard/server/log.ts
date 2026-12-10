// Event log for the Wizard: one JSON line per event in .factory/wizard/<session>.jsonl, in the shape of factory/events.schema.json. Gate and config decisions carry the rule, zone and level that decided them. It never leaves the machine.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Verdict } from "./gate.ts";

export type Actor = "human" | "agent" | "gate" | "config" | "wizard";
export type Who = { actor?: Actor; source?: string; on_behalf_of?: string; zone?: string; level?: number };
export type Log = (session: string, type: string, data: unknown, who?: Who) => void;

const ACTORS: Record<string, Actor> = {
  "permission.answer": "human",
  "proposal.decision": "human",
  "lead.prompt": "human",
  "permission.auto": "gate",
  checks: "gate",
  "agent.update": "agent",
  "agent.stop": "agent",
  "lead.report": "agent",
};

export function gateWho(type: string, data: unknown): Who {
  const d = data as Partial<Verdict> & { verdict?: Partial<Verdict> | string };
  const v = type === "permission.auto" ? d : type === "permission.request" && typeof d?.verdict === "object" ? d.verdict : undefined;
  if (!v?.rule) return {};
  const who: Who = { actor: v.rule === "permissions" ? "config" : "gate", source: `${v.rule}: ${v.reason}` };
  if (v.zone !== undefined) who.zone = v.zone;
  if (v.level !== undefined) who.level = v.level;
  return who;
}

export function event(session: string, type: string, data: unknown, who: Who = {}) {
  return { schema: 1, at: new Date().toISOString(), session, type, actor: ACTORS[type] ?? "wizard", ...gateWho(type, data), ...who, data };
}

export function fileLog(repo: string): Log {
  const dir = join(repo, ".factory/wizard");
  mkdirSync(dir, { recursive: true });
  return (session, type, data, who) => {
    appendFileSync(join(dir, `${session}.jsonl`), `${JSON.stringify(event(session, type, data, who))}\n`);
  };
}

export const noLog: Log = () => undefined;
