// Event log for the Wizard: one JSON line per event in .factory/wizard/<session>.jsonl, in the shape of factory/events.schema.json. It never leaves the machine.
// Gate and config decisions carry the rule, zone and level that decided them. Modes: off, local (default) and research, which adds the participant code once they consent.
// The window shows which mode is on, and a person can add a note to the log to mark a moment for later. Events from a thread in another repo carry that repo.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Verdict } from "./gate.ts";
import type { Hub } from "./hub.ts";

export type Actor = "human" | "agent" | "gate" | "config" | "wizard";
export type Who = { actor?: Actor; source?: string; on_behalf_of?: string; zone?: string; level?: number; repo?: string };
export type Log = (session: string, type: string, data: unknown, who?: Who) => void;
export type LogMode = "off" | "local" | "research";
export type Research = { participant: string; study: string };

const ACTORS: Record<string, Actor> = {
  "permission.answer": "human",
  "note.added": "human",
  "proposal.decision": "human",
  acceptance: "human",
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

export function inRepo(thread: { name: string; repo: string } | undefined, who?: Who): Who | undefined {
  return thread && thread.name !== thread.repo ? { repo: thread.name, ...who } : who;
}

export function logMode(raw: unknown): LogMode {
  if (raw === false || raw === "off") return "off";
  return raw === "research" ? "research" : "local";
}

const consentFile = (repo: string) => join(repo, ".factory/wizard/consent.json");

export function hasConsent(repo: string, research: Research): boolean {
  if (!existsSync(consentFile(repo))) return false;
  const saved = JSON.parse(readFileSync(consentFile(repo), "utf8")) as Partial<Research>;
  return saved.participant === research.participant && saved.study === research.study;
}

export function saveConsent(repo: string, research: Research): void {
  mkdirSync(join(repo, ".factory/wizard"), { recursive: true });
  writeFileSync(consentFile(repo), `${JSON.stringify({ ...research, at: new Date().toISOString() })}\n`);
}

export function fileLog(repo: string, base: Who = {}): Log {
  const dir = join(repo, ".factory/wizard");
  mkdirSync(dir, { recursive: true });
  return (session, type, data, who) => {
    appendFileSync(join(dir, `${session}.jsonl`), `${JSON.stringify(event(session, type, data, { ...base, ...who }))}\n`);
  };
}

export const noLog: Log = () => undefined;

export function openLog(repo: string, mode: LogMode, research?: Research): Log {
  if (mode === "off") return noLog;
  if (mode === "research" && research?.participant && hasConsent(repo, research)) return fileLog(repo, { on_behalf_of: research.participant });
  return fileLog(repo);
}

export interface LogStatus {
  mode: LogMode;
  participant?: string;
}

export function logStatus(repo: string, mode: LogMode, research?: Research): LogStatus {
  if (mode === "research" && research?.participant && hasConsent(repo, research)) return { mode, participant: research.participant };
  return { mode: mode === "off" ? "off" : "local" };
}

export function registerNotes(hub: Hub, log: Log): void {
  hub.on("note.add", (e, reply) => {
    const text = String((e.data as { text?: unknown } | undefined)?.text ?? "").trim();
    if (!text) return reply({ type: "error", data: "a note needs some text" });
    log(e.session ?? "notes", "note.added", { text });
    reply({ type: "note.added", session: e.session, data: { text } });
  });
}
