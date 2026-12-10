// Wizard threads: reads factory/wizard.yaml, gives each agent session its own git worktree and branch, wires the UI's messages to the agent runner,
// lets the zone gate answer permission requests the autonomy map allows, and writes every event to the local log.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import type * as acp from "@agentclientprotocol/sdk";
import { AgentRunner, type Decide } from "./runner.ts";
import { addWorktree, branchName, said, spawnConnect, type Connect } from "./worktree.ts";
import { DEFAULT_AGENTS, isLocal, pickAgent, readAgents, type Agents } from "./agents.ts";
import type { DeskEvent, Hub } from "./hub.ts";
import { forPeople, judge, once, pickOption, readGate } from "./gate.ts";
import { changes, openDraftPr } from "./review.ts";
import { DEFAULT_CHECKS, isCurrent, readChecks, runChecks, type CheckRun, type CheckStep, type Scope } from "./checks.ts";
import { decideProposal, readFactory, readProposals } from "./factory.ts";
import { logMode, openLog, type Log, type LogMode, type Research } from "./log.ts";
import { nextState, type ThreadState } from "./states.ts";
import { findDuplicate, ghPrs, issueOf, proposalsFor, type ListPrs } from "./duplicates.ts";
import { readMax, Slots } from "./capacity.ts";

export { branchName, spawnConnect, type Connect } from "./worktree.ts";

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
}

interface Session {
  id: string;
  branch: string;
  worktree: string;
  base: string;
  prompt: string;
  state: ThreadState;
  transcript: string;
  turn: string;
  reply: string;
  runner: AgentRunner;
  checks?: CheckRun;
  stop?: () => void;
  pending: Map<string, (outcome: acp.RequestPermissionOutcome) => void>;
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
    "api.anthropic.com", "*.anthropic.com", "claude.ai", "*.claude.ai", "*.claude.com", "api.openai.com", "*.openai.com", "chatgpt.com",
    "*.googleapis.com", "accounts.google.com", "github.com", "*.github.com", "*.githubusercontent.com", "registry.npmjs.org",
  ],
  checks: DEFAULT_CHECKS,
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
  };
}

const TRANSCRIPT = 4000;

export class Sessions {
  private readonly sessions = new Map<string, Session>();
  private readonly log: Log;
  private readonly slots: Slots;
  onState?: (id: string, state: ThreadState, reply: string, title: string) => void;

  constructor(
    private readonly repo: string,
    private readonly hub: Hub,
    private readonly config: DeskConfig,
    private readonly connect: Connect = spawnConnect,
    private readonly prs: ListPrs = ghPrs(repo),
  ) {
    this.log = openLog(repo, config.eventLog, config.research);
    this.slots = new Slots(readMax(config.maxThreads));
  }

  register(): void {
    const text = (e: DeskEvent, key: string) => String((e.data as Record<string, unknown> | undefined)?.[key] ?? "");
    const safely = (work: () => unknown) => (e: DeskEvent, reply: (e: DeskEvent) => void) =>
      void Promise.resolve()
        .then(work)
        .catch((err: Error) => reply({ type: "error", session: e.session, data: err.message }));
    const handle = (type: string, work: (e: DeskEvent) => unknown) =>
      this.hub.on(type, (e, reply) => safely(() => work(e))(e, reply));
    handle("session.prompt", (e) => this.prompt(e.session, text(e, "prompt")));
    handle("session.done", (e) => this.done(e.session));
    handle("session.cancel", (e) => this.cancel(e.session));
    handle("session.close", (e) => this.close(e.session));
    handle("permission.answer", (e) => this.answer(e.session, text(e, "id"), text(e, "optionId") || undefined));
    this.hub.on("review.get", (e, reply) =>
      safely(() => reply({ type: "review", session: e.session, data: this.review(e.session) }))(e, reply),
    );
    handle("checks.run", (e) => this.check(e.session));
    this.hub.on("factory.get", (e, reply) => safely(() => reply({ type: "factory", data: readFactory(this.repo) }))(e, reply));
    handle("proposal.decide", (e) => this.decide(e.session, text(e, "path"), text(e, "status"), text(e, "note")));
    handle("pr.open", (e) => this.openPr(e.session));
  }

  transcript(session: string | undefined): string {
    return this.get(session).transcript;
  }

  list(): { id: string; branch: string; worktree: string; state: ThreadState }[] {
    return [...this.sessions.values()].map(({ id, branch, worktree, state }) => ({ id, branch, worktree, state }));
  }

  async prompt(session: string | undefined, text: string): Promise<void> {
    const s = this.get(session);
    this.track(s, "session.prompt");
    await s.runner.prompt(text);
  }

  async done(session: string | undefined): Promise<void> {
    const s = this.get(session);
    this.track(s, "thread.done");
    await this.close(s.id);
  }

  async start(prompt: string, agentName?: string, mcpServers: acp.McpServer[] = [], model?: string): Promise<string> {
    if (!prompt.trim()) throw new Error("a session needs a prompt");
    await this.unique(prompt, "Not started");
    const id = randomUUID();
    const branch = branchName(this.config.branchPrefix, prompt, id);
    const worktree = addWorktree(this.repo, this.config.worktrees, branch);
    const base = execFileSync("git", ["-C", worktree, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const emit = (type: string, data: unknown) => {
      this.log(id, type, data);
      this.hub.broadcast({ type, session: id, data });
      const s = this.sessions.get(id);
      if (s) {
        s.transcript = (s.transcript + said(type, data)).slice(-TRANSCRIPT);
        s.turn += type === "agent.stop" ? "" : said(type, data);
        if (type === "agent.stop") [s.reply, s.turn] = [s.turn.trim(), ""];
        this.track(s, type, data);
      }
      if (type === "agent.stop") void this.check(id, "related").catch((err: Error) => emit("error", err.message));
    };
    const pending = new Map<string, (outcome: acp.RequestPermissionOutcome) => void>();
    const agent = pickAgent(this.config.agents, agentName, model);
    const local = isLocal(agent.profile);
    const runner = new AgentRunner(worktree, emit, this.gate(id, worktree, pending, emit, local), this.config.quietMinutes * 60_000);
    const s: Session = { id, branch, worktree, base, prompt, state: "queued", transcript: "", turn: "", reply: "", runner, pending };
    this.sessions.set(id, s);
    const slot = this.slots.take(id);
    const launch = slot.ready.then(async (waited) => {
      if (waited < 0) return;
      if (slot.queued) this.log(id, "thread.dequeued", { seconds: Math.round(waited / 1000) });
      const { target, stop } = this.connect(agent.profile, worktree);
      s.stop = stop;
      await runner.start(target, mcpServers);
      emit("session.started", { branch, worktree, prompt, agent: agent.name, local });
      void runner.prompt(prompt + this.hint(prompt)).catch((err: Error) => emit("error", err.message));
    });
    if (!slot.queued) await launch.catch((err: Error) => (this.slots.release(id), this.sessions.delete(id), Promise.reject(err)));
    else {
      emit("thread.queued", { branch, prompt, ...this.slots.counts, max: this.slots.max });
      void launch.catch((err: Error) => emit("error", err.message));
    }
    return id;
  }

  private hint(prompt: string): string {
    const issue = issueOf(prompt);
    const known = issue === undefined ? [] : proposalsFor(this.repo, issue);
    return known.length > 0 ? `\n\nA proposal for #${issue} is already in ${known.join(", ")}. Build on it; do not write a new one.` : "";
  }

  async duplicate(text: string, verb = "Not started", self?: Session): Promise<string | undefined> {
    const dup = await findDuplicate(text, [...this.sessions.values()], this.prs, self);
    if (!dup) return undefined;
    this.log(self?.id ?? "wizard", "duplicate.found", dup);
    this.hub.broadcast({ type: "error", data: `${verb}: ${dup.reason}.` });
    return dup.reason;
  }

  private async unique(text: string, verb: string, self?: Session): Promise<void> {
    const reason = await this.duplicate(text, verb, self);
    if (reason) throw new Error(`${verb}: ${reason}.`);
  }

  answer(session: string | undefined, requestId: string, optionId?: string): void {
    const s = this.get(session);
    const resolve = s.pending.get(requestId);
    s.pending.delete(requestId);
    if (!resolve) return;
    this.log(s.id, "permission.answer", { id: requestId, optionId: optionId ?? null, by: "human" });
    this.track(s, "permission.answer");
    resolve(optionId ? { outcome: "selected", optionId } : { outcome: "cancelled" });
  }

  review(session: string | undefined) {
    const s = this.get(session);
    const files = changes(s.worktree, s.base, readGate(this.repo).map);
    if (s.checks && !s.checks.stale && !isCurrent(s.checks, s.worktree)) {
      s.checks = { ...s.checks, stale: true };
      this.hub.broadcast({ type: "checks", session: s.id, data: s.checks });
    }
    return { base: s.base, files, proposals: readProposals(s.worktree, files.map((f) => f.path)) };
  }

  async decide(session: string | undefined, path: string, status: string, note: string): Promise<void> {
    if (status !== "approved" && status !== "rejected") throw new Error("a proposal is approved or rejected");
    const s = this.get(session);
    const proposal = decideProposal(s.worktree, path, status);
    this.log(s.id, "proposal.decision", { path, status, note, by: "human" });
    this.hub.broadcast({ type: "proposal.decided", session: s.id, data: { path, status: proposal.status, note } });
    const next = status === "approved" ? "Continue with the spec, plan and tasks next to it (station 3)." : "Revise the proposal or stop.";
    await s.runner.prompt(`A person ${status} the proposal in ${path}.${note ? ` Their note: ${note}` : ""} ${next}`);
  }

  async check(session: string | undefined, scope: Scope = "full") {
    const s = this.get(session);
    const result = await runChecks(this.repo, s.worktree, s.base, this.config.checks, scope);
    s.checks = result;
    this.log(s.id, "checks", result);
    this.hub.broadcast({ type: "checks", session: s.id, data: result });
    this.track(s, "checks", result);
    return result;
  }

  async openPr(session: string | undefined): Promise<string> {
    const s = this.get(session);
    const checks = s.checks?.ok && s.checks.scope === "full" && isCurrent(s.checks, s.worktree) ? s.checks : await this.check(session);
    if (!checks.clean) throw new Error("the worktree has uncommitted changes; commit them before opening a pull request");
    if (!checks.ok) throw new Error("checks fail; fix them before opening a pull request");
    await this.unique(s.prompt, "No new pull request", s);
    const title = s.prompt.split("\n")[0].slice(0, 72);
    const body = `Opened from Factory Wizard as a draft. A person reviews and merges.\n\n## Prompt\n\n${s.prompt}\n\n## Checks\n\nAll checks passed in Factory Wizard at commit ${checks.commit}.\n\n${checks.results.map((r) => `- ✓ ${r.name}`).join("\n")}`;
    const url = await openDraftPr(s.worktree, s.branch, title, body);
    this.log(s.id, "pr.opened", { url });
    this.hub.broadcast({ type: "pr.opened", session: s.id, data: { url } });
    this.track(s, "pr.opened");
    return url;
  }

  async cancel(session: string | undefined): Promise<void> {
    const s = this.get(session);
    for (const id of [...s.pending.keys()]) this.answer(session, id);
    await s.runner.cancel();
  }

  async close(session: string | undefined): Promise<void> {
    const s = this.get(session);
    for (const id of [...s.pending.keys()]) this.answer(session, id);
    this.slots.release(s.id);
    await s.runner.close();
    s.stop?.();
    this.track(s, "session.closed");
    this.sessions.delete(s.id);
    this.hub.broadcast({ type: "session.closed", session: s.id });
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.sessions.keys()].map((id) => this.close(id)));
  }

  private gate(session: string, worktree: string, pending: Session["pending"], emit: (type: string, data: unknown) => void, local: boolean): Decide {
    const { map, tools } = readGate(this.repo);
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

  private track(s: Session, type: string, data?: unknown): void {
    const state = nextState(s.state, { type, data, pending: s.pending.size });
    if (state === s.state) return;
    s.state = state;
    this.log(s.id, "thread.state", { state });
    this.hub.broadcast({ type: "thread.state", session: s.id, data: { state } });
    this.onState?.(s.id, state, s.reply, s.prompt.split("\n")[0].trim());
  }

  private get(session: string | undefined): Session {
    const s = this.sessions.get(session ?? "");
    if (!s) throw new Error(`no session ${session}`);
    return s;
  }
}
