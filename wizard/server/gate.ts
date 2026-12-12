// Zone gate for the Wizard: answers an agent's permission request from factory/autonomy.yaml and factory/permissions.json, or hands it to a person.
// Each zone is manual or auto (ADR-0005). Reads are always allowed. In an auto zone, edits and commands that name files go ahead; in a manual zone they ask.
// Sensitive calls ask in both modes: a file in a manual zone (the strictest zone wins), network fetches, paths outside the worktree, calls that name no file,
// commands on sensitive_commands, and irreversible connector tools. Denied connector tools are refused. An old level still works: 0 closed, 1-2 manual, 3+ auto.
// Each verdict names the rule that made it: permissions.json, the autonomy map, the lead rule or local-only. The lead agent has its own rule: it reads and uses the Wizard thread tools, and never edits code or runs commands.
// People never get "Always allow": the agent would stop asking and later calls would skip the gate, so an always-answer goes to the agent as a one-time answer.
// A closed zone (closed: true, or level 0) is shut to agents: any call that names a file there is refused, so secrets stay out of every prompt.
// Zones marked local_only refuse any agent that is not on a local model; calls that name no file then ask a person.
// threadGate is what a thread uses: allowed calls go ahead, the rest wait for a person's answer in the thread.
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, matchesGlob, relative } from "node:path";
import { parse } from "yaml";
import { randomUUID } from "node:crypto";
import type * as acp from "@agentclientprotocol/sdk";
import type { Decide } from "./runner.ts";

export type Mode = "manual" | "auto";

export interface Zone {
  name: string;
  paths: string[];
  level?: number;
  mode?: Mode;
  closed?: boolean;
  local_only?: boolean;
}

export interface AutonomyMap {
  default_level?: number;
  default_mode?: Mode;
  sensitive_commands?: string[];
  zones: Zone[];
}

export interface ToolLists {
  approval: string[];
  deny: string[];
}

export interface Verdict {
  verdict: "allow" | "ask" | "deny";
  rule: "permissions" | "autonomy" | "lead" | "local-only";
  reason: string;
  zone?: string;
  level?: number;
  mode?: Mode;
}

const READS = ["read", "search", "think"];
const CHANGES = ["edit", "delete", "move", "execute"];

export function modeOf(zone: { mode?: Mode; level?: number }): Mode {
  return zone.mode ?? ((zone.level ?? 1) >= 3 ? "auto" : "manual");
}

export function isClosed(zone: Zone): boolean {
  return zone.closed === true || zone.level === 0;
}

export function zoneFor(map: AutonomyMap, path: string): { zone: string; level: number; mode: Mode } {
  const matches = map.zones.filter((z) => z.paths.some((p) => matchesGlob(path, p)));
  const pick = matches.find((z) => modeOf(z) === "manual") ?? matches[0];
  if (!pick) return { zone: "default", level: map.default_level ?? 1, mode: map.default_mode ?? modeOf({ level: map.default_level }) };
  return { zone: pick.name, level: pick.level ?? (modeOf(pick) === "auto" ? 3 : 1), mode: modeOf(pick) };
}

export function sensitive(map: AutonomyMap, label: string): string | undefined {
  return (map.sensitive_commands ?? []).find((c) => label.includes(c));
}

export function localOnly(map: AutonomyMap, call: acp.ToolCallUpdate, root: string, local: boolean): Verdict | undefined {
  const zones = map.zones.filter((z) => z.local_only);
  if (local || zones.length === 0 || `${call.name ?? ""} ${call.title ?? ""}`.includes(WIZARD_TOOLS)) return undefined;
  const paths = (call.locations ?? []).map((l) => (isAbsolute(l.path) ? relative(root, l.path) : l.path));
  const hit = zones.find((z) => paths.some((p) => z.paths.some((g) => matchesGlob(p, g))));
  if (hit) return { verdict: "deny", rule: "local-only", reason: `zone ${hit.name} only runs on a local model`, zone: hit.name, level: hit.level };
  if (paths.length === 0 && call.kind !== "think") return { verdict: "ask", rule: "local-only", reason: "this repo has local-only zones and the call names no file" };
  return undefined;
}

export function closed(map: AutonomyMap, call: acp.ToolCallUpdate, root: string): Verdict | undefined {
  const paths = (call.locations ?? []).map((l) => (isAbsolute(l.path) ? relative(root, l.path) : l.path));
  const zone = map.zones.find((z) => isClosed(z) && paths.some((p) => z.paths.some((g) => matchesGlob(p, g))));
  return zone && { verdict: "deny", rule: "autonomy", reason: `zone ${zone.name} is closed to agents`, zone: zone.name, level: 0 };
}

export function judge(map: AutonomyMap, tools: ToolLists, call: acp.ToolCallUpdate, worktree: string, local = false): Verdict {
  const label = `${call.name ?? ""} ${call.title ?? ""}`;
  if (tools.deny.some((t) => label.includes(t))) return { verdict: "deny", rule: "permissions", reason: "tool is on a connector deny list" };
  const guard = closed(map, call, worktree) ?? localOnly(map, call, worktree, local);
  if (guard) return guard;
  if (tools.approval.some((t) => label.includes(t))) return { verdict: "ask", rule: "permissions", reason: "irreversible connector tool" };

  const kind = call.kind ?? "unknown";
  if (READS.includes(kind)) return { verdict: "allow", rule: "autonomy", reason: `${kind} is always allowed` };
  if (kind === "fetch") return { verdict: "ask", rule: "autonomy", reason: "fetching from the network is sensitive" };
  if (!CHANGES.includes(kind)) return { verdict: "ask", rule: "autonomy", reason: `tool kind ${kind} always asks` };
  const command = kind === "execute" ? sensitive(map, label) : undefined;
  if (command) return { verdict: "ask", rule: "autonomy", reason: `${command} is a sensitive command` };

  const paths = (call.locations ?? []).map((l) => (isAbsolute(l.path) ? relative(worktree, l.path) : l.path));
  if (paths.some((p) => p.startsWith(".."))) return { verdict: "ask", rule: "autonomy", reason: "path outside the worktree" };
  if (paths.length === 0) return { verdict: "ask", rule: "autonomy", reason: "no file location to match a zone" };

  const zones = paths.map((p) => zoneFor(map, p));
  const { zone, level, mode } = zones.find((z) => z.mode === "manual") ?? zones[0];
  if (mode === "auto") return { verdict: "allow", rule: "autonomy", reason: `${kind} allowed, zone ${zone} is auto`, zone, level, mode };
  return { verdict: "ask", rule: "autonomy", reason: `${kind} needs a person, zone ${zone} is manual`, zone, level, mode };
}

export const WIZARD_TOOLS = "mcp__wizard__";

export function judgeLead(call: acp.ToolCallUpdate): Verdict {
  const label = `${call.name ?? ""} ${call.title ?? ""}`;
  if (label.includes(WIZARD_TOOLS)) return { verdict: "allow", rule: "lead", reason: "Wizard thread tool" };
  if (call.kind === "read" || call.kind === "search" || call.kind === "think") return { verdict: "allow", rule: "lead", reason: `${call.kind} allowed for the lead` };
  if (call.kind && ["edit", "delete", "move", "execute"].includes(call.kind)) {
    return { verdict: "deny", rule: "lead", reason: "the lead coordinates and does not change code; start a thread for it" };
  }
  return { verdict: "ask", rule: "lead", reason: `tool kind ${call.kind ?? "unknown"} asks for the lead` };
}

export function readGate(repo: string): { map: AutonomyMap; tools: ToolLists } {
  const mapPath = join(repo, "factory/autonomy.yaml");
  const map: AutonomyMap = existsSync(mapPath) ? parse(readFileSync(mapPath, "utf8")) : { default_mode: "manual", zones: [] };
  const permissionsPath = join(repo, "factory/permissions.json");
  const tools: ToolLists = { approval: [], deny: [] };
  if (existsSync(permissionsPath)) {
    for (const policy of Object.values(JSON.parse(readFileSync(permissionsPath, "utf8")) as Record<string, ToolLists>)) {
      tools.approval.push(...policy.approval);
      tools.deny.push(...policy.deny);
    }
  }
  return { map, tools };
}

export function pickOption(options: acp.PermissionOption[], verdict: Verdict["verdict"]): string | undefined {
  const kinds = verdict === "allow" ? ["allow_once", "allow_always"] : ["reject_once", "reject_always"];
  for (const kind of kinds) {
    const option = options.find((o) => o.kind === kind);
    if (option) return option.optionId;
  }
  return undefined;
}

export function forPeople(options: acp.PermissionOption[]): acp.PermissionOption[] {
  const safe = options.filter((o) => o.kind !== "allow_always");
  return safe.some((o) => o.kind === "allow_once") ? safe : options;
}

export function once(options: acp.PermissionOption[], outcome: acp.RequestPermissionOutcome): acp.RequestPermissionOutcome {
  if (outcome.outcome !== "selected") return outcome;
  const picked = options.find((o) => o.optionId === outcome.optionId);
  const single = options.find((o) => o.kind === "allow_once");
  return picked?.kind === "allow_always" && single ? { outcome: "selected", optionId: single.optionId } : outcome;
}

export function threadGate(repo: string, worktree: string, pending: Map<string, (o: acp.RequestPermissionOutcome) => void>, emit: (type: string, data: unknown) => void, local: boolean): Decide {
  const { map, tools } = readGate(repo);
  return async (request) => {
    const verdict = judge(map, tools, request.toolCall, worktree, local);
    const optionId = verdict.verdict === "ask" ? undefined : pickOption(request.options, verdict.verdict);
    if (optionId) {
      emit("permission.auto", { ...verdict, optionId, toolCall: request.toolCall });
      return { outcome: "selected", optionId };
    }
    return new Promise((resolve) => {
      const id = randomUUID();
      pending.set(id, (outcome) => resolve(once(request.options, outcome)));
      emit("permission.request", { id, verdict, ...request, options: forPeople(request.options) });
    });
  };
}
