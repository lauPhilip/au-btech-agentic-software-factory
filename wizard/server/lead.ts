// Lead agent for a Wizard project: one ACP session in the project's main repo that the user chats with. It starts with the project
// context, coordinates the work through the Wizard thread tools, and is never allowed to edit code or run commands itself.
// Once a turn has run a command, fetched a page, used a connector or listed new issues, the lead has read outside text, so its next threads need a person's OK.
// Each user message carries the GitHub sign-in state when it is new, so the lead asks for sign-in before issue or PR work.
// With several repos the lead learns each one's about line and state, may read the checked-out ones, and never reads a zone closed in that repo.
// A second start for a project whose lead is still starting is refused, so clicking Start twice makes one lead, not two.
// A slim agent profile (local models) gets a short system prompt with only the thread tools; see slim.ts.
// After the project's review_by date, the primer tells the lead to ask once whether the context is still right.
// The primer carries the project context (wizard/server/context.ts), read fresh at each start. Claude agents get it in the system prompt, others
// in the first message. Threads never get it; the lead puts what a thread needs into its task brief. Before each later message the lead reads
// the project again; when the context hash changed, the message starts with "Project context changed" and the new context.
import { randomUUID } from "node:crypto";
import type * as acp from "@agentclientprotocol/sdk";
import { AgentRunner, UNTRUSTED_RULE } from "./runner.ts";
import { isLocal, pickAgent } from "./agents.ts";
import { githubLine, githubStatus, type GitHubStatus } from "./github.ts";
import { closed, forPeople, judgeLead, localOnly, once, pickOption, readGate } from "./gate.ts";
import type { DeskEvent, Hub } from "./hub.ts";
import type { Log } from "./log.ts";
import { readProject, type Project, type RepoStatus } from "./projects.ts";
import { contextBlock, readsSystemPrompt } from "./context.ts";
import type { Connect, DeskConfig } from "./sessions.ts";

function repoLines(repos: RepoStatus[]): string {
  if (repos.length <= 1) return "";
  const line = (r: RepoStatus) =>
    `- ${r.github}${r.main ? " (main)" : ""}: ${r.state}${r.path && !r.main ? `, at ${r.path}` : ""}.${r.about ? ` ${r.about}` : ""}`;
  return `\n## Repos\n\nName the repo in start_thread. Only linked repos take threads; you may read read-only ones.\n\n${repos.map(line).join("\n")}`;
}

export function primer(project: Project, repos: RepoStatus[] = [], today = new Date().toISOString().slice(0, 10)): string {
  return [
    `You are the lead agent for the Factory Wizard project "${project.name}": ${project.description}`,
    "Your role is coordinator. Read anything you need, answer the user, write issues, and start, steer and stop threads with the",
    "mcp__wizard__ tools. Each thread is a sub-agent working in its own worktree under the autonomy map. You never edit files or",
    `run commands yourself; start a thread for that. New threads: ${project.threads.approval === "ask" ? "the user approves each one" : "you may start them yourself"}.`,
    "Keep each thread to one small task, and close threads that are done.",
    "Threads do not see the project context below. Put only what a thread needs into its task brief, or name items in start_thread's context list.",
    'When you write an issue, give it a "Done when" list, plus "Depends on" and "Found while working on #N" when they apply.',
    UNTRUSTED_RULE,
    ...(project.review_by && project.review_by < today
      ? [
          `The project context was due for review on ${project.review_by}. Ask the user once whether it is still right, and propose changes in a small pull request.`,
        ]
      : []),
    "",
    "## Project context",
    "",
    contextBlock(project).text,
    repoLines(repos),
  ].join("\n");
}

export class Lead {
  readonly id = `lead-${randomUUID().slice(0, 8)}`;
  private runner?: AgentRunner;
  private stop?: () => void;
  private primed = false;
  private inPrompt = true;
  private hash = "";
  private local = false;
  private busy = false;
  private github?: string;
  private readonly reports: string[] = [];
  private outside = false;
  private readonly pending = new Map<string, (outcome: acp.RequestPermissionOutcome) => void>();

  constructor(
    private project: Project,
    private readonly repo: string,
    private readonly hub: Hub,
    private readonly config: DeskConfig,
    private readonly connect: Connect,
    private readonly log: Log,
    private readonly mcpServers: acp.McpServer[] = [],
    private readonly gh: () => Promise<GitHubStatus> = () => githubStatus(),
    private readonly repos: () => RepoStatus[] = () => [],
  ) {}

  async start(): Promise<void> {
    const emit = (type: string, data: unknown) => this.emit(type, data);
    this.runner = new AgentRunner(this.repo, emit, (request) => this.decide(request), this.config.quietMinutes * 60_000);
    const agent = pickAgent(this.config.agents, this.project.agent, this.project.model);
    this.local = isLocal(agent.profile);
    this.inPrompt = !readsSystemPrompt(agent.profile);
    const { target, stop } = this.connect(agent.profile, this.repo);
    this.stop = stop;
    const slim = agent.profile.slim ? "lead" : undefined;
    await this.runner.start(target, this.mcpServers, this.inPrompt ? "" : primer(this.project, this.repos()), slim);
    const { hash, items } = contextBlock(this.project);
    this.hash = hash;
    this.emit("lead.started", {
      project: this.project.name,
      repo: this.repo,
      agent: agent.name,
      local: this.local,
      ...(slim && { slim: true }),
      context: { hash, items: items.map((i) => i.name) },
    });
  }

  get working(): boolean {
    return this.busy;
  }

  async prompt(text: string, show = true): Promise<acp.StopReason> {
    if (!this.runner) throw new Error("the lead has not started");
    if (show) this.emit("lead.prompt", { text });
    if (show) this.outside = false;
    this.busy = true;
    try {
      const line = show ? githubLine(await this.gh()) : this.github;
      const note = line !== this.github ? `${line}\n\n` : "";
      this.github = line;
      const changed = this.primed || !this.inPrompt ? this.changed() : "";
      const full =
        this.primed || !this.inPrompt ? `${changed}${note}${text}` : `${primer(this.project, this.repos())}\n\n${note}## The user's message\n\n${text}`;
      this.primed = true;
      return await this.runner.prompt(full);
    } finally {
      this.busy = false;
      this.flush();
    }
  }

  private changed(): string {
    try {
      this.project = readProject(this.repo, this.project.name);
    } catch {
      return "";
    }
    const block = contextBlock(this.project);
    if (block.hash === this.hash) return "";
    this.hash = block.hash;
    this.emit("lead.context", { hash: block.hash, items: block.items.map((i) => i.name) });
    return `Project context changed. The new context:\n\n${block.text}\n\n---\n\n`;
  }

  get readOutside(): boolean {
    return this.outside;
  }

  get projectName(): string {
    return this.project.name;
  }

  report(text: string, ask = true, thread?: string): void {
    this.emit("lead.report", { text, thread });
    if (!ask) return;
    this.reports.push(text);
    this.flush();
  }

  private flush(): void {
    if (this.busy || !this.primed || this.reports.length === 0) return;
    const text = `Thread reports from the Wizard:\n\n${this.reports.splice(0).join("\n\n")}`;
    void this.prompt(text, false).catch((err: Error) => this.emit("error", err.message));
  }

  answer(requestId: string, optionId?: string): void {
    const resolve = this.pending.get(requestId);
    this.pending.delete(requestId);
    this.log(this.id, "permission.answer", { id: requestId, optionId: optionId ?? null, by: "human" });
    resolve?.(optionId ? { outcome: "selected", optionId } : { outcome: "cancelled" });
  }

  async close(): Promise<void> {
    for (const id of [...this.pending.keys()]) this.answer(id);
    await this.runner?.close();
    this.stop?.();
    this.emit("lead.closed", {});
  }

  private emit(type: string, data: unknown): void {
    if (type === "agent.update" && (data as acp.SessionUpdate).sessionUpdate === "tool_call") this.mark(data as acp.ToolCall);
    this.log(this.id, type, data);
    const event: DeskEvent = { type: type.startsWith("lead.") ? type : `lead.${type}`, session: this.id, data };
    this.hub.broadcast(event);
  }

  private mark(call: acp.ToolCallUpdate): void {
    const name = `${(call._meta?.claudeCode as { toolName?: string } | undefined)?.toolName ?? ""} ${call.title ?? ""}`;
    if (call.kind === "fetch" || call.kind === "execute" || /mcp__(?!wizard__)|mcp__wizard__list_new_issues/.test(name)) this.outside = true;
  }

  private decide(request: acp.RequestPermissionRequest): Promise<acp.RequestPermissionOutcome> {
    this.mark(request.toolCall);
    const { map } = readGate(this.repo);
    const others = this.repos().filter((r) => r.path && !r.main);
    const shut = others.map((r) => closed(readGate(r.path!).map, request.toolCall, r.path!)).find(Boolean);
    const verdict = closed(map, request.toolCall, this.repo) ?? shut ?? localOnly(map, request.toolCall, this.repo, this.local) ?? judgeLead(request.toolCall);
    const optionId = verdict.verdict === "ask" ? undefined : pickOption(request.options, verdict.verdict);
    if (optionId) {
      this.emit("permission.auto", { ...verdict, optionId, toolCall: request.toolCall });
      return Promise.resolve({ outcome: "selected", optionId });
    }
    return new Promise((resolve) => {
      const id = randomUUID();
      this.pending.set(id, (outcome) => resolve(once(request.options, outcome)));
      this.emit("permission.request", { id, verdict, ...request, options: forPeople(request.options) });
    });
  }
}

export class Leads {
  private readonly leads = new Map<string, Lead>();
  private readonly starting = new Set<string>();

  constructor(
    private readonly repo: string,
    private readonly hub: Hub,
    private readonly config: DeskConfig,
    private readonly connect: Connect,
    private readonly log: Log,
    private readonly mcpServers: (project: Project) => acp.McpServer[] | Promise<acp.McpServer[]> = () => [],
    private readonly gh?: () => Promise<GitHubStatus>,
    private readonly repos: (project: Project) => RepoStatus[] = () => [],
  ) {}

  register(): void {
    const field = (e: DeskEvent, key: string) => String((e.data as Record<string, unknown> | undefined)?.[key] ?? "");
    const on = (type: string, work: (e: DeskEvent) => unknown) =>
      this.hub.on(
        type,
        (e, reply) =>
          void Promise.resolve()
            .then(() => work(e))
            .catch((err: Error) => reply({ type: "error", session: e.session, data: err.message })),
      );
    on("lead.start", (e) => this.start(field(e, "project")));
    on("lead.prompt", (e) => this.get(e.session).prompt(field(e, "text")));
    on("lead.answer", (e) => this.get(e.session).answer(field(e, "id"), field(e, "optionId") || undefined));
    on("lead.close", (e) => this.close(e.session));
  }

  async start(name: string): Promise<string> {
    if (this.starting.has(name)) throw new Error(`The lead for ${name} is still starting`);
    this.starting.add(name);
    try {
      const project = readProject(this.repo, name);
      const lead = new Lead(project, this.repo, this.hub, this.config, this.connect, this.log, await this.mcpServers(project), this.gh, () =>
        this.repos(project),
      );
      this.leads.set(lead.id, lead);
      await lead.start();
      return lead.id;
    } finally {
      this.starting.delete(name);
    }
  }

  report(project: string, text: string, ask = true, thread?: string): void {
    for (const lead of this.leads.values()) if (lead.projectName === project) lead.report(text, ask, thread);
  }

  get(id: string | undefined): Lead {
    const lead = this.leads.get(id ?? "");
    if (!lead) throw new Error(`no lead ${id}`);
    return lead;
  }

  async close(id: string | undefined): Promise<void> {
    await this.get(id).close();
    this.leads.delete(id ?? "");
  }

  outside(project: string): boolean {
    return [...this.leads.values()].some((lead) => lead.projectName === project && lead.readOutside);
  }

  working(): boolean {
    return [...this.leads.values()].some((lead) => lead.working);
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.leads.keys()].map((id) => this.close(id)));
  }
}
