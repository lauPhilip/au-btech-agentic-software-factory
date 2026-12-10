// Zone gate for the Wizard: answers an agent's permission request from factory/autonomy.yaml and factory/permissions.json, or hands it to a person.
// Level per tool kind: reads at 1+, edits at 2+, commands and fetches at 3+, anything else always asks. Irreversible connector tools always ask; denied ones are refused.
// Each verdict names the rule that made it: permissions.json, the autonomy map, or the lead rule. The lead agent has its own rule: it reads and uses the Wizard thread tools, and never edits code or runs commands.
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, matchesGlob, relative } from "node:path";
import { parse } from "yaml";
import type * as acp from "@agentclientprotocol/sdk";

export interface Zone {
  name: string;
  paths: string[];
  level: number;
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
  rule: "permissions" | "autonomy" | "lead";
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

export function judge(map: AutonomyMap, tools: ToolLists, call: acp.ToolCallUpdate, worktree: string): Verdict {
  const label = `${call.name ?? ""} ${call.title ?? ""}`;
  if (tools.deny.some((t) => label.includes(t))) return { verdict: "deny", rule: "permissions", reason: "tool is on a connector deny list" };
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
