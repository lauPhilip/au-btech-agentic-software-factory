// Event log for the Wizard: one JSON line per event in .factory/wizard/<session>.jsonl, in the shape of factory/events.schema.json. It never leaves the machine.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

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

export function event(session: string, type: string, data: unknown, who: Who = {}) {
  return { schema: 1, at: new Date().toISOString(), session, type, actor: ACTORS[type] ?? "wizard", ...who, data };
}

export function fileLog(repo: string): Log {
  const dir = join(repo, ".factory/wizard");
  mkdirSync(dir, { recursive: true });
  return (session, type, data, who) => {
    appendFileSync(join(dir, `${session}.jsonl`), `${JSON.stringify(event(session, type, data, who))}\n`);
  };
}

export const noLog: Log = () => undefined;
