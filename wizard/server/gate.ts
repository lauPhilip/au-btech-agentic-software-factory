// Zone gate for the Wizard: answers an agent's permission request from factory/autonomy.yaml and factory/permissions.json, or hands it to a person.
// Level per tool kind: reads at 1+, edits at 2+, commands and fetches at 3+, anything else always asks. Irreversible connector tools always ask; denied ones are refused.
// Each verdict names the rule that made it: permissions.json, the autonomy map, the lead rule or local-only. The lead agent has its own rule: it reads and uses the Wizard thread tools, and never edits code or runs commands.
// People never get "Always allow": the agent would stop asking and later calls would skip the gate, so an always-answer goes to the agent as a one-time answer.
// A zone at level 0 is closed to agents: any call that names a file there is refused, so secrets stay out of every prompt.
// Zones marked local_only refuse any agent that is not on a local model; calls that name no file then ask a person.
// threadGate is what a thread uses: allowed calls go ahead, the rest wait for a person's answer in the thread.
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, matchesGlob, relative } from "node:path";
import { parse } from "yaml";
import { randomUUID } from "node:crypto";
import type * as acp from "@agentclientprotocol/sdk";
import type { Decide } from "./runner.ts";

export interface Zone {
  name: string;
  paths: string[];
  level: number;
  local_only?: boolean;
}

export interface AutonomyMap {
  default_level: number;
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
}

export const LEVEL_FOR_KIND: Partial<Record<acp.ToolKind, number>> = {
  read: 1,
  search: 1,
  think: 1,
  edit: 2,
  delete: 2,
  move: 2,
  execute: 3,
  fetch: 3,
};

export function zoneFor(map: AutonomyMap, path: string): { zone: string; level: number } {
  const matches = map.zones.filter((z) => z.paths.some((p) => matchesGlob(path, p)));
  if (matches.length === 0) return { zone: "default", level: map.default_level };
  const strictest = matches.reduce((a, b) => (b.level < a.level ? b : a));
  return { zone: strictest.name, level: strictest.level };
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
  const zone = map.zones.find((z) => z.level === 0 && paths.some((p) => z.paths.some((g) => matchesGlob(p, g))));
  return zone && { verdict: "deny", rule: "autonomy", reason: `zone ${zone.name} is closed to agents`, zone: zone.name, level: 0 };
}

export function judge(map: AutonomyMap, tools: ToolLists, call: acp.ToolCallUpdate, worktree: string, local = false): Verdict {
  const label = `${call.name ?? ""} ${call.title ?? ""}`;
  if (tools.deny.some((t) => label.includes(t))) return { verdict: "deny", rule: "permissions", reason: "tool is on a connector deny list" };
  const guard = closed(map, call, worktree) ?? localOnly(map, call, worktree, local);
  if (guard) return guard;
  if (tools.approval.some((t) => label.includes(t))) return { verdict: "ask", rule: "permissions", reason: "irreversible connector tool" };

  const needed = call.kind ? LEVEL_FOR_KIND[call.kind] : undefined;
  if (needed === undefined) return { verdict: "ask", rule: "autonomy", reason: `tool kind ${call.kind ?? "unknown"} always asks` };

  const paths = (call.locations ?? []).map((l) => (isAbsolute(l.path) ? relative(worktree, l.path) : l.path));
  if (paths.some((p) => p.startsWith(".."))) return { verdict: "ask", rule: "autonomy", reason: "path outside the worktree" };
  if (paths.length === 0 && needed >= 2) return { verdict: "ask", rule: "autonomy", reason: "no file location to match a zone" };

  const zones = paths.length > 0 ? paths.map((p) => zoneFor(map, p)) : [{ zone: "default", level: map.default_level }];
  const { zone, level } = zones.reduce((a, b) => (b.level < a.level ? b : a));
  if (level >= needed) return { verdict: "allow", rule: "autonomy", reason: `${call.kind} allowed at level ${level}`, zone, level };
  return { verdict: "ask", rule: "autonomy", reason: `${call.kind} needs level ${needed}, zone is at ${level}`, zone, level };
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
  const map: AutonomyMap = existsSync(mapPath) ? parse(readFileSync(mapPath, "utf8")) : { default_level: 1, zones: [] };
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
