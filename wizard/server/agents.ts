// Agent profiles for the Wizard: named ACP agents from factory/wizard.yaml. A commercial profile uses your own sign-in (Claude, ChatGPT, Google),
// a local profile points an agent at a model server on this machine through env. model_env, key_env and home_env name the env vars for a chosen model, an API key and the folder where the agent keeps its login, and only counts as local when every *_BASE_URL or *_HOST in env is this machine. A project's fixed model wins over the one picked on this machine. `agent` names the default profile; the old `agent: {command, args}` form still works.
// prompt: slim (the default for local profiles) gives Claude agents a short system prompt, few tools and no thinking, so small models cope; full keeps Claude Code's own.
import type { AgentCommand } from "./runner.ts";

export interface AgentProfile extends AgentCommand {
  local: boolean;
  modelEnv?: string;
  keyEnv?: string;
  homeEnv?: string;
  slim?: boolean;
}

export interface Agents {
  default: string;
  profiles: Record<string, AgentProfile>;
}

export const DEFAULT_AGENTS: Agents = {
  default: "claude",
  profiles: { claude: { command: "npx", args: ["-y", "@agentclientprotocol/claude-agent-acp@0.116.0"], local: false } },
};

function profile(name: string, raw: unknown): AgentProfile {
  const p = (raw ?? {}) as Partial<AgentProfile>;
  if (typeof p.command !== "string" || !p.command) throw new Error(`agent profile "${name}" needs a command`);
  const env = Object.fromEntries(Object.entries(p.env ?? {}).map(([k, v]) => [k, String(v)]));
  const r = raw as { model_env?: string; key_env?: string; home_env?: string; prompt?: string };
  if (r.prompt !== undefined && r.prompt !== "slim" && r.prompt !== "full") throw new Error(`agent profile "${name}": prompt is slim or full`);
  const profile: AgentProfile = { command: p.command, args: (p.args ?? []).map(String), env, local: p.local === true };
  if ((r.prompt ?? (profile.local ? "slim" : "full")) === "slim") profile.slim = true;
  if (r.model_env) profile.modelEnv = r.model_env;
  if (r.key_env) profile.keyEnv = r.key_env;
  if (r.home_env) profile.homeEnv = r.home_env;
  return profile;
}

export function readAgents(agent: unknown, agents: unknown): Agents {
  if (agent && typeof agent === "object")
    return {
      default: DEFAULT_AGENTS.default,
      profiles: { [DEFAULT_AGENTS.default]: profile(DEFAULT_AGENTS.default, { ...DEFAULT_AGENTS.profiles.claude, ...agent }) },
    };
  const listed = Object.entries((agents ?? {}) as Record<string, unknown>).map(([name, raw]) => [name, profile(name, raw)]);
  const profiles = { ...DEFAULT_AGENTS.profiles, ...Object.fromEntries(listed) };
  const name = typeof agent === "string" && agent ? agent : DEFAULT_AGENTS.default;
  if (!profiles[name]) throw new Error(`factory/wizard.yaml: agent "${name}" is not in agents`);
  return { default: name, profiles };
}

export function pickAgent(agents: Agents, name?: string, model?: string): { name: string; profile: AgentProfile } {
  const chosen = name || agents.default;
  const profile = agents.profiles[chosen];
  if (!profile) throw new Error(`no agent profile "${chosen}"; add it under agents in factory/wizard.yaml`);
  if (!model || !profile.modelEnv) return { name: chosen, profile };
  return { name: chosen, profile: { ...profile, env: { ...profile.env, [profile.modelEnv]: model } } };
}

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

function onThisMachine(value: string): boolean {
  try {
    return LOOPBACK.includes(new URL(value.includes("://") ? value : `http://${value}`).hostname);
  } catch {
    return false;
  }
}

export function isLocal(profile: AgentProfile): boolean {
  const servers = Object.entries(profile.env ?? {}).filter(([key]) => /_(BASE_URL|HOST)$/.test(key));
  return profile.local && servers.every(([, value]) => onThisMachine(value));
}
