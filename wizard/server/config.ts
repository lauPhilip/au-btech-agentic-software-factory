// Factory Wizard settings from factory/wizard.yaml: the agent profiles, where worktrees and branches go, the event log mode, timeouts,
// sign-out, agent hosts, the thread limit, the check commands, the repair budget, the agent per station (stations: propose, implement, verify;
// verify_agent still works), Verify screenshots, opt-in mutation testing, the night shift and the issue triggers. Missing keys fall back to the defaults here.
// In a project with several repos, a thread in another repo takes that repo's own worktrees, branch prefix, checks, repair budget, verifier and screenshots.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import { DEFAULT_AGENTS, readAgents, type Agents } from "./agents.ts";
import { DEFAULT_CHECKS, readChecks, type CheckStep } from "./checks.ts";
import { logMode, type LogMode, type Research } from "./log.ts";
import { readMax } from "./capacity.ts";
import { readTries } from "./repair.ts";
import { readShots, type ShotsConfig } from "./screenshots.ts";
import { readMutation, type MutationConfig } from "./mutation.ts";
import { readNight, type NightConfig } from "./night.ts";
import { readTriggers, type Trigger } from "./triggers.ts";

export interface DeskConfig {
  agents: Agents;
  worktrees: string;
  branchPrefix: string;
  eventLog: LogMode;
  quietMinutes: number;
  checkSeconds?: number;
  signOut?: { minutes: number; onLock: boolean };
  research: Research;
  agentHosts?: string[];
  maxThreads?: number;
  checks: CheckStep[];
  repairTries?: number;
  verifyAgent?: string;
  screenshots?: ShotsConfig;
  mutation?: MutationConfig;
  night?: NightConfig;
  triggers?: Trigger[];
  stations: Stations;
}

export type Station = "propose" | "implement" | "verify";
export type Stations = Partial<Record<Station, string>>;

export function readStations(raw: unknown): Stations {
  const map = (raw ?? {}) as Record<string, unknown>;
  return Object.fromEntries(["propose", "implement", "verify"].filter((s) => typeof map[s] === "string").map((s) => [s, map[s]])) as Stations;
}

export const DEFAULT_CONFIG: DeskConfig = {
  agents: DEFAULT_AGENTS,
  worktrees: ".factory/worktrees",
  branchPrefix: "wizard/",
  eventLog: "local",
  quietMinutes: 10,
  checkSeconds: 60,
  research: { participant: "", study: "" },
  agentHosts: [
    "api.anthropic.com",
    "*.anthropic.com",
    "claude.ai",
    "*.claude.ai",
    "*.claude.com",
    "api.openai.com",
    "*.openai.com",
    "chatgpt.com",
    "*.googleapis.com",
    "accounts.google.com",
    "github.com",
    "*.github.com",
    "*.githubusercontent.com",
    "registry.npmjs.org",
    "api.nuget.org",
    "globalcdn.nuget.org",
    "pypi.org",
    "files.pythonhosted.org",
  ],
  checks: DEFAULT_CHECKS,
  stations: {},
};

export function readConfig(repo: string): DeskConfig {
  const path = join(repo, "factory/wizard.yaml");
  if (!existsSync(path)) return DEFAULT_CONFIG;
  const raw = parse(readFileSync(path, "utf8")) ?? {};
  return {
    agents: readAgents(raw.agent, raw.agents),
    worktrees: raw.worktrees ?? DEFAULT_CONFIG.worktrees,
    branchPrefix: raw.branch_prefix ?? DEFAULT_CONFIG.branchPrefix,
    eventLog: logMode(raw.event_log),
    quietMinutes: Number(raw.agent_timeout_minutes ?? DEFAULT_CONFIG.quietMinutes),
    checkSeconds: Number(raw.agent_check_seconds ?? DEFAULT_CONFIG.checkSeconds),
    signOut: { minutes: Number(raw.sign_out_after_minutes ?? 30), onLock: raw.sign_out_on_lock !== false },
    research: { ...DEFAULT_CONFIG.research, ...raw.research },
    agentHosts: raw.agent_hosts === "any" ? undefined : (raw.agent_hosts ?? DEFAULT_CONFIG.agentHosts),
    maxThreads: readMax(raw.max_threads),
    checks: readChecks(raw.checks),
    repairTries: readTries(raw.repair_tries),
    verifyAgent: readStations(raw.stations).verify ?? raw.verify_agent,
    stations: readStations(raw.stations),
    screenshots: readShots(raw.screenshots),
    mutation: readMutation(raw.mutation),
    night: readNight(raw.night_shift),
    triggers: readTriggers(raw.triggers, readNight(raw.night_shift)),
  };
}

export function repoConfig(home: DeskConfig, homeRepo: string, repo: string): DeskConfig {
  if (resolve(repo) === resolve(homeRepo)) return home;
  const own = readConfig(repo);
  return {
    ...home,
    worktrees: own.worktrees,
    branchPrefix: own.branchPrefix,
    checks: own.checks,
    repairTries: own.repairTries,
    verifyAgent: own.verifyAgent,
    stations: own.stations,
    screenshots: own.screenshots,
    mutation: own.mutation,
  };
}
