// Export of factory events for a study: merges the Wizard logs in .factory/wizard/ with the git history (autonomy, decisions, reverts), swaps names for stable codes,
// and drops prompts, file content and paths unless asked. Writes CSV and OCEL 2.0 JSON (https://www.ocel-standard.org). Nothing is sent anywhere.
// In a project with several repos, a thread's events name its repo, so a study can compare autonomy across repos.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { autonomyHistory, decisionHistory, type FactoryEvent } from "./history.js";
import { revertHistory } from "./followup.js";
import { modeOf } from "../autonomy.js";

const COLUMNS = ["at", "session", "type", "actor", "source", "zone", "mode", "on_behalf_of", "outcome", "repo"] as const;
const PARTICIPANT = /^p-\d+$/;

export function readLogs(repo = "."): FactoryEvent[] {
  const dir = join(repo, ".factory/wizard");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".jsonl"))
    .flatMap((f) => readFileSync(join(dir, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as FactoryEvent))
    .filter((e) => e.schema === 1);
}

export function outcome(e: FactoryEvent): string {
  const d = (e.data ?? {}) as Record<string, unknown>;
  const value = d.decision ?? d.verdict ?? d.optionId ?? d.status ?? d.ok ?? d.state ?? (e.type === "autonomy.changed" ? `${d.from ?? "none"}->${d.to}` : undefined);
  return typeof value === "object" || value === undefined || value === null ? "" : String(value);
}

export function pseudonymise(events: FactoryEvent[], withContent = false): (FactoryEvent & { outcome: string })[] {
  const codes = new Map<string, string>();
  const code = (name: string) => {
    if (PARTICIPANT.test(name)) return name;
    if (!codes.has(name)) codes.set(name, `person-${codes.size + 1}`);
    return codes.get(name) as string;
  };
  return events.map((e) => {
    const out = { ...e, ...(e.mode === undefined && e.level !== undefined ? { mode: e.level === 0 ? ("closed" as const) : modeOf({ level: e.level }) } : {}), outcome: outcome(e) };
    delete out.level;
    if (e.on_behalf_of) out.on_behalf_of = code(e.on_behalf_of);
    if (!withContent) delete out.data;
    return out;
  });
}

const cell = (v: unknown) => (v === undefined ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

export function toCsv(events: (FactoryEvent & { outcome: string })[]): string {
  return [COLUMNS.join(","), ...events.map((e) => COLUMNS.map((c) => cell(e[c])).join(","))].join("\n") + "\n";
}

export function toOcel(events: (FactoryEvent & { outcome: string })[]) {
  const objects = new Map<string, { id: string; type: string; attributes: [] }>();
  const link = (type: string, id: string | number | undefined) => {
    if (id === undefined || id === "") return [];
    const key = `${type}:${id}`;
    objects.set(key, { id: key, type, attributes: [] });
    return [{ objectId: key, qualifier: type }];
  };
  const attributes = ["actor", "source", "mode", "outcome"] as const;
  return {
    objectTypes: ["session", "zone", "person", "repo"].map((name) => ({ name, attributes: [] })),
    eventTypes: [...new Set(events.map((e) => e.type))].map((name) => ({ name, attributes: attributes.map((a) => ({ name: a, type: "string" })) })),
    events: events.map((e, i) => ({
      id: `e${i + 1}`,
      type: e.type,
      time: e.at,
      attributes: attributes.filter((a) => e[a] !== undefined).map((a) => ({ name: a, value: String(e[a]) })),
      relationships: [...link("session", e.session), ...link("zone", e.zone), ...link("person", e.on_behalf_of), ...link("repo", e.repo)],
    })),
    objects: [...objects.values()],
  };
}

export function exportEvents(repo = ".", out = ".factory/export", withContent = false): number {
  const all = [...readLogs(repo), ...autonomyHistory(repo), ...decisionHistory(repo), ...revertHistory(repo)].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const events = pseudonymise(all, withContent);
  mkdirSync(join(repo, out), { recursive: true });
  writeFileSync(join(repo, out, "events.csv"), toCsv(events));
  writeFileSync(join(repo, out, "events.ocel.json"), `${JSON.stringify(toOcel(events), null, 2)}\n`);
  return events.length;
}
