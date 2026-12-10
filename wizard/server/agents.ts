// Agent profiles for the Wizard: named ACP agents from factory/wizard.yaml. A commercial profile uses your own sign-in (Claude, ChatGPT, Google),
// a local profile points an agent at a model server on this machine through env. `agent` names the default profile; the old `agent: {command, args}` form still works.
import type { AgentCommand } from "./runner.ts";

export interface AgentProfile extends AgentCommand {
  local: boolean;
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
  return { command: p.command, args: (p.args ?? []).map(String), env, local: p.local === true };
}

export function readAgents(agent: unknown, agents: unknown): Agents {
  if (agent && typeof agent === "object") return { default: DEFAULT_AGENTS.default, profiles: { [DEFAULT_AGENTS.default]: profile(DEFAULT_AGENTS.default, { ...DEFAULT_AGENTS.profiles.claude, ...agent }) } };
  const listed = Object.entries((agents ?? {}) as Record<string, unknown>).map(([name, raw]) => [name, profile(name, raw)]);
  const profiles = { ...DEFAULT_AGENTS.profiles, ...Object.fromEntries(listed) };
  const name = typeof agent === "string" && agent ? agent : DEFAULT_AGENTS.default;
  if (!profiles[name]) throw new Error(`factory/wizard.yaml: agent "${name}" is not in agents`);
  return { default: name, profiles };
}

export function pickAgent(agents: Agents, name?: string): { name: string; profile: AgentProfile } {
  const chosen = name || agents.default;
  const profile = agents.profiles[chosen];
  if (!profile) throw new Error(`no agent profile "${chosen}"; add it under agents in factory/wizard.yaml`);
  return { name: chosen, profile };
}
