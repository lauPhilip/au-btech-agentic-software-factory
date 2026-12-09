// Desk sessions: reads factory/desk.yaml, gives each agent session its own git worktree and branch, and wires the UI's messages to the agent runner.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import type * as acp from "@agentclientprotocol/sdk";
import { AgentRunner, spawnAgent, type AgentCommand, type Decide, type Target } from "./runner.ts";
import type { DeskEvent, Hub } from "./hub.ts";

export interface DeskConfig {
  agent: AgentCommand;
  worktrees: string;
  branchPrefix: string;
}

export type Connect = (agent: AgentCommand, cwd: string) => { target: Target; stop?: () => void };

interface Session {
  id: string;
  branch: string;
  worktree: string;
  runner: AgentRunner;
  stop?: () => void;
  pending: Map<string, (outcome: acp.RequestPermissionOutcome) => void>;
}

export const DEFAULT_CONFIG: DeskConfig = {
  agent: { command: "npx", args: ["-y", "@agentclientprotocol/claude-agent-acp@0.116.0"] },
  worktrees: ".factory/worktrees",
  branchPrefix: "desk/",
};

export function readConfig(repo: string): DeskConfig {
  const path = join(repo, "factory/desk.yaml");
  if (!existsSync(path)) return DEFAULT_CONFIG;
  const raw = parse(readFileSync(path, "utf8")) ?? {};
  return {
    agent: { ...DEFAULT_CONFIG.agent, ...raw.agent },
    worktrees: raw.worktrees ?? DEFAULT_CONFIG.worktrees,
    branchPrefix: raw.branch_prefix ?? DEFAULT_CONFIG.branchPrefix,
  };
}

export function branchName(prefix: string, prompt: string, id: string): string {
  const words = prompt.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").slice(0, 5).join("-");
  return `${prefix}${words || "session"}-${id.slice(0, 6)}`;
}

export function addWorktree(repo: string, dir: string, branch: string): string {
  const path = join(repo, dir, branch.replaceAll("/", "-"));
  execFileSync("git", ["-C", repo, "worktree", "add", "-b", branch, path, "HEAD"], { stdio: "pipe" });
  return path;
}

const spawnConnect: Connect = (agent, cwd) => {
  const { target, child } = spawnAgent(agent, cwd);
  return { target, stop: () => child.kill() };
};

export class Sessions {
  private readonly sessions = new Map<string, Session>();

  constructor(
    private readonly repo: string,
    private readonly hub: Hub,
    private readonly config: DeskConfig,
    private readonly connect: Connect = spawnConnect,
  ) {}

  register(): void {
    const text = (e: DeskEvent, key: string) => String((e.data as Record<string, unknown> | undefined)?.[key] ?? "");
    const safely = (work: () => unknown) => (e: DeskEvent, reply: (e: DeskEvent) => void) =>
      void Promise.resolve()
        .then(work)
        .catch((err: Error) => reply({ type: "error", session: e.session, data: err.message }));
    const handle = (type: string, work: (e: DeskEvent) => unknown) =>
      this.hub.on(type, (e, reply) => safely(() => work(e))(e, reply));
    handle("session.start", (e) => this.start(text(e, "prompt")));
    handle("session.prompt", (e) => this.get(e.session).runner.prompt(text(e, "prompt")));
    handle("session.cancel", (e) => this.cancel(e.session));
    handle("session.close", (e) => this.close(e.session));
    handle("permission.answer", (e) => this.answer(e.session, text(e, "id"), text(e, "optionId") || undefined));
  }

  list(): { id: string; branch: string; worktree: string }[] {
    return [...this.sessions.values()].map(({ id, branch, worktree }) => ({ id, branch, worktree }));
  }

  async start(prompt: string): Promise<string> {
    if (!prompt.trim()) throw new Error("a session needs a prompt");
    const id = randomUUID();
    const branch = branchName(this.config.branchPrefix, prompt, id);
    const worktree = addWorktree(this.repo, this.config.worktrees, branch);
    const emit = (type: string, data: unknown) => this.hub.broadcast({ type, session: id, data });
    const pending = new Map<string, (outcome: acp.RequestPermissionOutcome) => void>();
    const runner = new AgentRunner(worktree, emit, this.ask(id, pending));
    const { target, stop } = this.connect(this.config.agent, worktree);
    this.sessions.set(id, { id, branch, worktree, runner, stop, pending });
    await runner.start(target);
    emit("session.started", { branch, worktree, prompt });
    void runner.prompt(prompt).catch((err: Error) => emit("error", err.message));
    return id;
  }

  answer(session: string | undefined, requestId: string, optionId?: string): void {
    const s = this.get(session);
    const resolve = s.pending.get(requestId);
    s.pending.delete(requestId);
    resolve?.(optionId ? { outcome: "selected", optionId } : { outcome: "cancelled" });
  }

  async cancel(session: string | undefined): Promise<void> {
    const s = this.get(session);
    for (const id of [...s.pending.keys()]) this.answer(session, id);
    await s.runner.cancel();
  }

  async close(session: string | undefined): Promise<void> {
    const s = this.get(session);
    for (const id of [...s.pending.keys()]) this.answer(session, id);
    await s.runner.close();
    s.stop?.();
    this.sessions.delete(s.id);
    this.hub.broadcast({ type: "session.closed", session: s.id });
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.sessions.keys()].map((id) => this.close(id)));
  }

  private ask(session: string, pending: Session["pending"]): Decide {
    return (request) =>
      new Promise((resolve) => {
        const id = randomUUID();
        pending.set(id, resolve);
        this.hub.broadcast({ type: "permission.request", session, data: { id, ...request } });
      });
  }

  private get(session: string | undefined): Session {
    const s = this.sessions.get(session ?? "");
    if (!s) throw new Error(`no session ${session}`);
    return s;
  }
}
