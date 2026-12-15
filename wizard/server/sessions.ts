// Wizard threads: gives each agent session its own git worktree and branch, wires the UI's messages to the agent runner,
// lets the zone gate answer permission requests the autonomy map allows, and writes every event to the local log.
// A thread may run in another repo of the project: its worktree, gate, checks, verifier and repair loop then follow that repo's own factory/ config.
// Threads that share a change name are parts of one change across repos; their pull requests link each other and carry the merge order (see changes.ts).
// Verify starts in handover.ts, with the thread's criteria and Verify screenshots (screenshots.ts) when the thread changed UI files.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import type * as acp from "@agentclientprotocol/sdk";
import { AgentRunner } from "./runner.ts";
import { addWorktree, branchName, said, spawnConnect, type Connect } from "./worktree.ts";
import { isLocal, pickAgent } from "./agents.ts";
import type { DeskEvent, Hub } from "./hub.ts";
import { readGate, threadGate } from "./gate.ts";
import { changes, openDraftPr } from "./review.ts";
import { isCurrent, runChecks, type CheckRun, type Scope } from "./checks.ts";
import { saveCtrf } from "./ctrf.ts";
import { repoConfig, type DeskConfig } from "./config.ts";
import { isFactoryRepo } from "./repos.ts";
import { DEFAULT_TRIES, nextStep } from "./repair.ts";
import { acceptance, addVerifyWorktree, parseVerdict, type VerdictRecord } from "./verify.ts";
import { countFindings, heldBy, parseFindings, saveSarif } from "./findings.ts";
import { decideProposal, readFactory, readProposals } from "./factory.ts";
import { inRepo, openLog, type Log } from "./log.ts";
import { nextState, type ThreadState } from "./states.ts";
import { findDuplicate, ghPrs, issueOf, proposalsFor, type ListPrs } from "./duplicates.ts";
import { readMax, Slots } from "./capacity.ts";
import { ghComment, linkParts, tellParts, type Comment } from "./changes.ts";
import type { Capture } from "./screenshots.ts";
import { prText, startVerify } from "./handover.ts";
import type { Criteria } from "./criteria.ts";
import { afterPr, autoVerify, proofGate, proofSummary, proveVerdict, type ProofRecord, type Verifying } from "./proofrecord.ts";
import { dayGate, Guard, readBudget, type Budget } from "./budget.ts";

export { branchName, spawnConnect, type Connect } from "./worktree.ts";
export { DEFAULT_CONFIG, readConfig, type DeskConfig } from "./config.ts";

const TRANSCRIPT = 4000;

export type Where = { repo?: string; name?: string; change?: string; after?: string[] };

interface Session {
  id: string;
  repo: string;
  name: string;
  change?: string;
  after?: string[];
  url?: string;
  config: DeskConfig;
  branch: string;
  worktree: string;
  base: string;
  prompt: string;
  state: ThreadState;
  transcript: string;
  turn: string;
  reply: string;
  runner: AgentRunner;
  guard: Guard;
  checks?: CheckRun;
  tries: number;
  verifies?: string;
  verdict?: VerdictRecord;
  criteria?: Criteria;
  verifying?: Verifying;
  proof?: ProofRecord;
  stop?: () => void;
  pending: Map<string, (outcome: acp.RequestPermissionOutcome) => void>;
}

export class Sessions {
  private readonly sessions = new Map<string, Session>();
  private readonly log: Log;
  private readonly slots: Slots;
  private readonly budget: Budget;
  onState?: (id: string, state: ThreadState, reply: string, title: string) => void;
  capture?: Capture;

  constructor(
    readonly repo: string,
    private readonly hub: Hub,
    private readonly config: DeskConfig,
    private readonly connect: Connect = spawnConnect,
    private readonly prs: ListPrs = ghPrs(repo),
    private readonly comment: Comment = ghComment,
  ) {
    const write = openLog(repo, config.eventLog, config.research);
    this.log = (id, type, data, who) => write(id, type, data, inRepo(this.sessions.get(id), who));
    this.slots = new Slots(readMax(config.maxThreads));
    this.budget = readBudget(repo);
  }

  register(): void {
    const text = (e: DeskEvent, key: string) => String((e.data as Record<string, unknown> | undefined)?.[key] ?? "");
    const safely = (work: () => unknown) => (e: DeskEvent, reply: (e: DeskEvent) => void) =>
      void Promise.resolve().then(work).catch((err: Error) => reply({ type: "error", session: e.session, data: err.message }));
    const handle = (type: string, work: (e: DeskEvent) => unknown) => this.hub.on(type, (e, reply) => safely(() => work(e))(e, reply));
    handle("session.prompt", (e) => this.prompt(e.session, text(e, "prompt")));
    handle("session.done", (e) => this.done(e.session));
    handle("session.cancel", (e) => this.cancel(e.session));
    handle("budget.add", (e) => this.get(e.session).guard.add());
    handle("session.close", (e) => this.close(e.session));
    handle("permission.answer", (e) => this.answer(e.session, text(e, "id"), text(e, "optionId") || undefined));
    this.hub.on("review.get", (e, reply) => safely(() => reply({ type: "review", session: e.session, data: this.review(e.session) }))(e, reply));
    handle("checks.run", (e) => this.check(e.session));
    this.hub.on("factory.get", (e, reply) => safely(() => reply({ type: "factory", data: readFactory(this.repo) }))(e, reply));
    handle("proposal.decide", (e) => this.decide(e.session, text(e, "path"), text(e, "status"), text(e, "note")));
    handle("pr.open", (e) => this.openPr(e.session, text(e, "reason") || undefined));
    handle("verify.start", (e) => this.verify(e.session));
  }

  transcript = (session: string | undefined): string => this.get(session).transcript;

  list = (): { id: string; repo: string; name: string; change?: string; after?: string[]; branch: string; worktree: string; state: ThreadState }[] => [...this.sessions.values()].map(({ id, repo, name, change, after, branch, worktree, state }) => ({ id, repo, name, change, after, branch, worktree, state }));

  async prompt(session: string | undefined, text: string): Promise<void> {
    const s = this.get(session);
    this.track(s, "session.prompt");
    s.tries = 0;
    await s.guard.prompt(text);
  }

  async done(session: string | undefined): Promise<void> {
    const s = this.get(session);
    this.track(s, "thread.done");
    await this.close(s.id);
  }

  async start(prompt: string, agentName?: string, mcpServers: acp.McpServer[] = [], model?: string, verifies?: Session, where: Where = {}): Promise<string> {
    const repo = verifies?.repo ?? where.repo ?? this.repo;
    if (!prompt.trim()) throw new Error("a session needs a prompt");
    if (repo !== this.repo && !isFactoryRepo(repo)) throw new Error(`${repo} has no factory/ folder, so it is read only: adopt the factory there first`);
    const config = repoConfig(this.config, this.repo, repo);
    if (!verifies) dayGate(this.repo, this.budget);
    if (!verifies) await this.unique(prompt, "Not started", undefined, repo);
    const id = randomUUID();
    const commit = verifies?.checks?.commit ?? "";
    const branch = verifies ? `verify ${commit.slice(0, 7)}` : branchName(config.branchPrefix, prompt, id);
    const worktree = verifies ? addVerifyWorktree(repo, config.worktrees, commit, id) : addWorktree(repo, config.worktrees, branch);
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
        if (type === "agent.usage") s.guard.usage(data); else if (type === "agent.stop") s.guard.settle();
      }
      if (type === "agent.stop" && s?.verifies) this.verdict(s);
      else if (type === "agent.stop" && !s?.guard.hit) {
        const previous = s?.checks;
        void this.check(id, "related")
          .then((run) => (data === "end_turn" ? this.repair(id, run, previous) : undefined))
          .catch((err: Error) => emit("error", err.message));
      }
    };
    const pending = new Map<string, (outcome: acp.RequestPermissionOutcome) => void>();
    const agent = pickAgent(this.config.agents, agentName, model);
    const local = isLocal(agent.profile);
    const runner = new AgentRunner(worktree, emit, threadGate(repo, worktree, pending, emit, local), this.config.quietMinutes * 60_000);
    const guard = new Guard(this.budget, (text) => runner.prompt(text), () => runner.cancel(), emit);
    const s: Session = { id, repo, name: verifies?.name ?? where.name ?? repo, change: verifies ? undefined : where.change, after: verifies ? undefined : where.after, config, branch, worktree, base, prompt, state: "queued", transcript: "", turn: "", reply: "", runner, guard, pending, tries: 0, verifies: verifies?.id };
    this.sessions.set(id, s);
    const slot = this.slots.take(id);
    const launch = slot.ready.then(async (waited) => {
      if (waited < 0) return;
      if (slot.queued) this.log(id, "thread.dequeued", { seconds: Math.round(waited / 1000) });
      const { target, stop } = this.connect(agent.profile, worktree);
      s.stop = stop;
      await runner.start(target, mcpServers);
      emit("session.started", { branch, worktree, prompt, agent: agent.name, local, budget: { minutes: this.budget.threadMinutes, tokens: this.budget.threadTokens } });
      void guard.prompt(prompt + this.hint(prompt, repo)).catch((err: Error) => emit("error", err.message));
    });
    if (!slot.queued) await launch.catch((err: Error) => (this.slots.release(id), this.sessions.delete(id), Promise.reject(err)));
    else {
      emit("thread.queued", { branch, prompt, ...this.slots.counts, max: this.slots.max });
      void launch.catch((err: Error) => emit("error", err.message));
    }
    return id;
  }

  private hint(prompt: string, repo: string): string {
    const issue = issueOf(prompt);
    const known = issue === undefined ? [] : proposalsFor(repo, issue);
    return known.length > 0 ? `\n\nA proposal for #${issue} is already in ${known.join(", ")}. Build on it; do not write a new one.` : "";
  }

  async duplicate(text: string, verb = "Not started", self?: Session, repo = self?.repo ?? this.repo): Promise<string | undefined> {
    const same = [...this.sessions.values()].filter((t) => t.repo === repo && !t.verifies);
    const dup = await findDuplicate(text, same, repo === this.repo ? this.prs : ghPrs(repo), self);
    if (!dup) return undefined;
    this.log(self?.id ?? "wizard", "duplicate.found", dup);
    this.hub.broadcast({ type: "error", data: `${verb}: ${dup.reason}.` });
    return dup.reason;
  }

  private async unique(text: string, verb: string, self?: Session, repo?: string): Promise<void> {
    const reason = await this.duplicate(text, verb, self, repo);
    if (reason) throw new Error(`${verb}: ${reason}.`);
  }

  answer(session: string | undefined, id: string, optionId?: string, by = "human"): void {
    const s = this.get(session);
    const resolve = s.pending.get(id);
    s.pending.delete(id);
    if (!resolve) return;
    this.log(s.id, "permission.answer", { id, optionId: optionId ?? null, by });
    this.track(s, "permission.answer");
    resolve(optionId ? { outcome: "selected", optionId } : { outcome: "cancelled" });
  }

  review(session: string | undefined) {
    const s = this.get(session);
    const files = changes(s.worktree, s.base, readGate(s.repo).map);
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
    this.log(s.id, "acceptance", acceptance("proposal", s.worktree, status, s.checks, s.verdict, { path, note }));
    this.hub.broadcast({ type: "proposal.decided", session: s.id, data: { path, status: proposal.status, note } });
    this.track(s, "session.prompt");
    const next = status === "approved" ? "Continue with the spec, plan and tasks next to it (station 3)." : "Revise the proposal or stop.";
    await s.guard.prompt(`A person ${status} the proposal in ${path}.${note ? ` Their note: ${note}` : ""} ${next}`);
  }

  async check(session: string | undefined, scope: Scope = "full") {
    const s = this.get(session);
    const result = await runChecks(s.repo, s.worktree, s.base, s.config.checks, scope);
    saveCtrf(s.repo, result);
    s.checks = result;
    this.log(s.id, "checks", result);
    this.hub.broadcast({ type: "checks", session: s.id, data: result });
    this.track(s, "checks", result);
    if (!s.verifies && autoVerify(s.repo, s.worktree, s.base, result, s.verifying?.commit)) void this.verify(s.id).catch((err: Error) => this.hub.broadcast({ type: "error", session: s.id, data: err.message }));
    return result;
  }

  async openPr(session: string | undefined, reason?: string): Promise<string> {
    const s = this.get(session);
    const checks = s.checks?.ok && s.checks.scope === "full" && isCurrent(s.checks, s.worktree) ? s.checks : await this.check(session);
    if (!checks.clean) throw new Error("the worktree has uncommitted changes; commit them before opening a pull request");
    if (!checks.ok) throw new Error("checks fail; fix them before opening a pull request");
    const held = heldBy(s.repo, s.verdict, checks.commit);
    if (held) throw new Error(held);
    proofGate(s, checks.commit, reason, this.log);
    await this.unique(s.prompt, "No new pull request", s);
    const { title, body } = prText(s, checks, reason);
    const { parts, section } = linkParts(s, [...this.sessions.values()]);
    const url = (s.url = await openDraftPr(s.worktree, s.branch, title, section ? `${body}\n\n${section}` : body));
    await afterPr(s, checks.commit, url).catch((err: Error) => this.hub.broadcast({ type: "error", session: s.id, data: err.message }));
    if (s.change) await tellParts(s.change, s.name, url, parts, this.comment).catch((err: Error) => this.hub.broadcast({ type: "error", session: s.id, data: err.message }));
    this.log(s.id, "pr.opened", { url });
    this.log(s.id, "acceptance", acceptance("change", s.worktree, "draft PR", checks, s.verdict, { url, proof: proofSummary(s.proof, checks.commit) }));
    this.hub.broadcast({ type: "pr.opened", session: s.id, data: { url } });
    this.track(s, "pr.opened");
    return url;
  }

  async cancel(session: string | undefined): Promise<void> {
    for (const id of [...this.get(session).pending.keys()]) this.answer(session, id);
    await this.get(session).runner.cancel();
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

  closeAll = async (): Promise<void> => void (await Promise.all([...this.sessions.keys()].map((id) => this.close(id))));

  verify = (session: string | undefined): Promise<string> => {
    const s = this.get(session);
    const proposals = this.review(s.id).proposals.map((p) => p.path);
    return startVerify(s, { start: (prompt) => this.start(prompt, s.config.verifyAgent, [], undefined, s), log: this.log, hub: this.hub, proposals, capture: this.capture });
  };

  private verdict(verifier: Session): void {
    const verdict = parseVerdict(verifier.reply);
    if (!verdict || !verifier.verifies) return;
    const findings = parseFindings(verifier.reply);
    saveSarif(this.repo, verifier.base, findings);
    const data = { commit: verifier.base, verdict, verifier: verifier.id, findings, counts: countFindings(findings) };
    const author = this.sessions.get(verifier.verifies);
    if (author) author.verdict = data;
    if (author) void proveVerdict(author, verifier, data, { log: this.log, hub: this.hub }).catch((err: Error) => this.hub.broadcast({ type: "error", session: author.id, data: err.message }));
    this.log(verifier.verifies, "verify.verdict", data);
    this.hub.broadcast({ type: "verify.verdict", session: verifier.verifies, data });
  }

  private async repair(id: string, run: CheckRun, previous?: CheckRun): Promise<void> {
    const s = this.sessions.get(id);
    if (!s || s.state === "working" || s.state === "waiting") return;
    const step = nextStep(run, s.config.checks, s.tries, s.config.repairTries ?? DEFAULT_TRIES, previous, s.base);
    s.tries = step.tries;
    if (step.kind === "none") return;
    const type = step.kind === "try" ? "repair.try" : "repair.stop";
    this.log(id, type, step.data);
    this.hub.broadcast({ type, session: id, data: step.data });
    this.track(s, type);
    if (step.kind === "try") await s.guard.prompt(step.prompt);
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
