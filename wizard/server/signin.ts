// Agent sign-in for the Wizard: starts each agent profile, asks over ACP how you can sign in and whether you already are, and runs a sign-in.
// Terminal sign-ins run the agent's own login in a console window you can type in; agent-side sign-ins go through ACP authenticate.
// Each agent is checked on its own with a time limit, so one slow or stuck agent never blocks the others. Profiles that run the
// same command (say claude and local, both `npx -y <package>`) are checked one after another: two npx installs at once race into
// one cache folder and can leave the package half installed. When an agent fails before it answers, its row shows the last error line
// it printed, since "ACP connection closed" alone does not say why. registerAgents returns whether a sign-in is still running, which counts
// as busy for the idle sign-out, so a slow sign-in is never undone while it happens.
import { spawn } from "node:child_process";
import * as acp from "@agentclientprotocol/sdk";
import type { AgentProfile, Agents } from "./agents.ts";
import type { Hub } from "./hub.ts";
import type { Connect } from "./sessions.ts";

export interface SignInMethod {
  id: string;
  name: string;
  description: string;
  terminal: boolean;
  args: string[];
  env: Record<string, string>;
}

export interface AgentStatus {
  name: string;
  local: boolean;
  state: string;
  accounts: string[];
  methods: SignInMethod[];
  error?: string;
  key: boolean;
  model: boolean;
  default?: boolean;
}

export function errorLine(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return ([...lines].reverse().find((l) => /error/i.test(l)) ?? lines.at(-1) ?? "").slice(0, 300);
}

type Talk = (context: acp.ClientContext, init: acp.InitializeResponse) => Promise<void>;

async function talk(connect: Connect, profile: AgentProfile, cwd: string, work: Talk, ms = 0): Promise<void> {
  const { target, stop, errors } = connect(profile, cwd);
  let timer: NodeJS.Timeout | undefined;
  try {
    const run = acp.client({ name: "factory-wizard" }).connectWith(target, async (context) => {
      const init = await context.request(acp.methods.agent.initialize, {
        protocolVersion: acp.PROTOCOL_VERSION,
        clientCapabilities: { auth: { terminal: true } },
        clientInfo: { name: "factory-wizard", version: "0.1.0" },
      });
      await work(context, init);
    });
    run.catch(() => undefined);
    const late = new Promise<never>((_, fail) => {
      if (ms) timer = setTimeout(() => fail(new Error(`no answer in ${ms / 1000} seconds. It may still be downloading, so press Check again in a minute`)), ms);
    });
    await Promise.race([run, late]);
  } catch (err) {
    await new Promise((r) => setTimeout(r, 100));
    const line = errorLine(errors?.() ?? "");
    throw line && !(err as Error).message.startsWith("no answer") ? new Error(`${(err as Error).message}: ${line}`) : err;
  } finally {
    clearTimeout(timer);
    stop?.();
  }
}

function methodOf(m: acp.AuthMethod): SignInMethod {
  const terminal = "type" in m && m.type === "terminal";
  const t = m as acp.AuthMethodTerminal;
  return { id: m.id, name: m.name, description: m.description ?? "", terminal, args: terminal ? (t.args ?? []) : [], env: terminal ? (t.env ?? {}) : {} };
}

export async function probe(connect: Connect, name: string, profile: AgentProfile, cwd: string, ms = 60_000): Promise<AgentStatus> {
  const status: AgentStatus = { name, local: profile.local, state: "unknown", accounts: [], methods: [], key: !!profile.keyEnv, model: !!profile.modelEnv };
  try {
    await talk(
      connect,
      profile,
      cwd,
      async (context, init) => {
        status.methods = (init.authMethods ?? []).map(methodOf);
        if (!init.agentCapabilities?.auth?.status) return;
        const answer = await context.request(acp.methods.agent.auth.status, {});
        status.state = answer.state;
        status.accounts = (answer.accounts ?? []).map((a) => a.email ?? a.name ?? a.label);
      },
      ms,
    );
  } catch (err) {
    status.error = (err as Error).message;
  }
  return status;
}

export function terminalCommand(profile: AgentProfile, method: SignInMethod, platform = process.platform): [string, string[]] {
  const run = [profile.command, ...profile.args, ...method.args];
  if (platform === "win32") return [process.env.ComSpec ?? "cmd.exe", ["/d", "/c", "start", `"${method.name}"`, "/wait", "cmd", "/c", ...run]];
  if (platform === "darwin") return ["osascript", ["-e", `tell application "Terminal" to do script "${run.join(" ")}"`]];
  return ["x-terminal-emulator", ["-e", ...run]];
}

export async function signIn(connect: Connect, profile: AgentProfile, method: SignInMethod, cwd: string): Promise<boolean> {
  if (!method.terminal) {
    let ok = false;
    await talk(connect, profile, cwd, async (context) => {
      await context.request(acp.methods.agent.authenticate, { methodId: method.id });
      ok = true;
    });
    return ok;
  }
  const [command, args] = terminalCommand(profile, method);
  const child = spawn(command, args, { cwd, env: { ...process.env, ...profile.env, ...method.env }, stdio: "ignore", windowsVerbatimArguments: true });
  return new Promise((done) => child.on("exit", (code) => done(code === 0)).on("error", () => done(false)));
}

export function registerAgents(hub: Hub, agents: Agents, cwd: string, connect: Connect, checkSeconds = 60): () => boolean {
  let signing = 0;
  const send = (reply: (e: { type: string; data: unknown }) => void) => {
    const profiles = Object.entries(agents.profiles);
    const mark = (s: AgentStatus): AgentStatus => (s.name === agents.default ? { ...s, default: true } : s);
    reply({
      type: "agents",
      data: profiles.map(([name, p]): AgentStatus =>
        mark({ name, local: p.local, state: "checking", accounts: [], methods: [], key: !!p.keyEnv, model: !!p.modelEnv }),
      ),
    });
    const queues = new Map<string, Promise<unknown>>();
    for (const [name, p] of profiles) {
      const key = [p.command, ...p.args].join(" ");
      const next = (queues.get(key) ?? Promise.resolve())
        .then(() => probe(connect, name, p, cwd, checkSeconds * 1000))
        .then((s) => reply({ type: "agents.one", data: mark(s) }));
      queues.set(key, next);
    }
  };
  hub.on("agents.get", (_e, reply) => send(reply));
  hub.on("agents.signin", (e, reply) => {
    const { name, method } = (e.data ?? {}) as { name?: string; method?: string };
    const profile = name ? agents.profiles[name] : undefined;
    if (!profile) return reply({ type: "error", data: `no agent profile "${name}"` });
    signing++;
    void probe(connect, name!, profile, cwd, checkSeconds * 1000)
      .then((s) => s.methods.find((m) => m.id === method) ?? Promise.reject(new Error(`no sign-in method "${method}" for ${name}`)))
      .then((m) => signIn(connect, profile, m, cwd))
      .finally(() => signing--)
      .then(() => send((ev) => hub.broadcast(ev)))
      .catch((err: Error) => reply({ type: "error", data: err.message }));
  });
  return () => signing > 0;
}
