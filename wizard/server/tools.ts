// Wizard thread tools: what the lead agent can do with threads through the Wizard MCP server. Start a thread for one small task, list and
// read threads with their state, message or stop a thread, and read the project context. New threads go through the project's approval setting,
// and always ask a person when the lead has read outside text in this turn. A thread on an issue that an open thread or pull request
// already works on is not started; the answer says which one to continue. In a project with several repos the lead names the repo, and only a
// repo that is checked out here and has a factory/ folder takes threads. Work across repos is one thread per repo with the same change name;
// `after` names the repos whose part merges first (see changes.ts).
// For the Classify station the lead lists new issues and classifies them; the Wizard writes the labels (see classify.ts).
// start_thread may name context items (context.ts pickContext); only those reach the thread, under its brief. Threads get no other project context.
// start_thread may name a station (propose or implement); the thread then gets that station's agent from stations in factory/wizard.yaml.
// For the Grill station the lead grills one issue against factory/intent.yaml; the Wizard posts the result and closes killed issues (see grill.ts).
// A project whose connectors form the lethal trio without a decision record that accepts it starts no threads (see connectors.ts).
import type { Project, RepoStatus } from "./projects.ts";
import type { Sessions, Where } from "./sessions.ts";
import { afterRepos, changeName } from "./changes.ts";
import type { McpServer } from "@agentclientprotocol/sdk";
import type { Station as Classify } from "./classify.ts";
import { readConfig, type Station } from "./config.ts";
import { trioBlock } from "./connectors.ts";
import { contextBlock, pickContext } from "./context.ts";

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, { type: string; description: string; items?: { type: string } }>; required: string[] };
}

const str = (description: string) => ({ type: "string", description });
const list = (description: string) => ({ type: "array", description, items: { type: "string" } });

export const TOOLS: ToolDef[] = [
  {
    name: "start_thread",
    description: "Start a sub-agent thread in its own worktree for one small task.",
    inputSchema: {
      type: "object",
      properties: {
        title: str("Short title, verb first"),
        task: str("The full task brief for the sub-agent"),
        repo: str("owner/name of the repo to work in, from the project's repos; needed when it has several"),
        change: str("For work across repos: the same short change name, like new-checkout, on each repo's thread"),
        after: list("For work across repos: the repos (owner/name) whose part must merge before this one, like the database before the API"),
        station: str("propose to write a proposal, implement to build an approved one; picks that station's agent"),
        context: list(
          "Project context items the thread needs, word for word, by the names read_context shows, like AGENTS.md or notes/release.md. Threads get no other project context.",
        ),
      },
      required: ["title", "task"],
    },
  },
  {
    name: "list_threads",
    description: "List the project's threads with their branch and state.",
    inputSchema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "read_thread",
    description: "Read a thread's state and the latest things its agent said.",
    inputSchema: { type: "object", properties: { id: str("Thread id") }, required: ["id"] },
  },
  {
    name: "message_thread",
    description: "Send a follow-up message to a thread's agent.",
    inputSchema: { type: "object", properties: { id: str("Thread id"), text: str("The message") }, required: ["id", "text"] },
  },
  {
    name: "stop_thread",
    description: "Stop a thread. With done true it is marked done and closed to keep its context small.",
    inputSchema: { type: "object", properties: { id: str("Thread id"), done: { type: "boolean", description: "Mark the thread done" } }, required: ["id"] },
  },
  { name: "read_context", description: "Read the project's context and notes.", inputSchema: { type: "object", properties: {}, required: [] } },
  {
    name: "list_new_issues",
    description: "Classify station: list open GitHub issues that have no verdict yet, with the labels you may use.",
    inputSchema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "classify_issue",
    description: "Classify station: give one issue a verdict. The Wizard adds the labels and, unless ready, posts your reason as a comment.",
    inputSchema: {
      type: "object",
      properties: {
        issue: { type: "number", description: "Issue number" },
        verdict: str("ready, needs-info or out-of-scope"),
        labels: list("Labels from list_new_issues, e.g. type and size"),
        zones: list("Zones from factory/autonomy.yaml the work would touch"),
        repo: str("owner/name of the issue's repo, when the project has several"),
        reason: str("Why, in one or two plain sentences; for needs-info, the question to ask"),
      },
      required: ["issue", "verdict", "reason"],
    },
  },
  {
    name: "grill_issue",
    description:
      "Grill station: record your skills/grill verdict on one issue. The Wizard posts it; kill labels the issue killed and closes it as not planned.",
    inputSchema: {
      type: "object",
      properties: {
        issue: { type: "number", description: "Issue number" },
        verdict: str("go, reshape or kill"),
        goals: list("Goals from factory/intent.yaml the issue serves"),
        repo: str("owner/name of the issue's repo, when the project has several"),
        reason: str("The grill result in two or three plain sentences; for kill, why it does not fit the intent"),
      },
      required: ["issue", "verdict", "reason"],
    },
  },
];

export const REPORTED = ["idle", "blocked", "review", "done"];

const REPLY = 3000;

export function threadReport(title: string, state: string, reply: string): string {
  const text = reply.trim();
  const body = text.length > REPLY ? `${text.slice(0, REPLY)}…` : text;
  return `Thread "${title}" is now ${state}.${body ? ` Its last message:\n\n${body}` : ""}`;
}

export type Approve = (title: string, task: string) => Promise<boolean>;

export class ThreadTools {
  private readonly started = new Set<string>();

  constructor(
    private readonly sessions: Sessions,
    private readonly project: Project,
    private readonly approve: Approve = () => Promise.resolve(true),
    private readonly servers: () => McpServer[] = () => [],
    private readonly outside: () => boolean = () => false,
    private readonly classifier?: Classify,
    private readonly repos: () => RepoStatus[] = () => [],
    private readonly stopped: () => string | undefined = () => undefined,
  ) {}

  async call(name: string, args: Record<string, unknown>): Promise<string> {
    const text = (key: string) => {
      const value = args[key];
      if (typeof value !== "string" || !value.trim()) throw new Error(`${name} needs ${key}`);
      return value;
    };
    switch (name) {
      case "start_thread":
        return this.start(
          text("title"),
          text("task"),
          typeof args.repo === "string" ? args.repo : undefined,
          { change: args.change, after: args.after },
          args.station === "propose" || args.station === "implement" ? args.station : undefined,
          args.context,
        );
      case "list_threads": {
        const names = new Map(this.repos().map((r) => [r.path, r.github]));
        return JSON.stringify(
          this.sessions.list().map(({ id, repo, change, after, branch, state }) => ({ id, repo: names.get(repo) ?? repo, change, after, branch, state })),
        );
      }
      case "read_thread": {
        const thread = this.sessions.list().find((t) => t.id === text("id"));
        if (!thread) throw new Error(`no thread ${text("id")}`);
        return JSON.stringify({ ...thread, said: this.sessions.transcript(thread.id) });
      }
      case "message_thread":
        void this.sessions.prompt(text("id"), text("text")).catch(() => undefined);
        return "sent";
      case "stop_thread":
        await (args.done === true ? this.sessions.done(text("id")) : this.sessions.close(text("id")));
        return args.done === true ? "done and closed" : "stopped";
      case "read_context":
        return contextBlock(this.project).text;
      case "list_new_issues":
        return this.classifier ? this.classifier.newIssues() : "the Classify station is not set up";
      case "classify_issue":
        return this.classifier ? this.classifier.classify(args) : "the Classify station is not set up";
      case "grill_issue":
        return this.classifier ? this.classifier.grill(args) : "the Grill station is not set up";
      default:
        throw new Error(`unknown tool ${name}`);
    }
  }

  owns(id: string): boolean {
    return this.started.has(id);
  }

  private where(name?: string): { repo?: string; name?: string } {
    const repos = this.repos();
    if (repos.length <= 1 && !name) return {};
    if (!name) throw new Error(`say which repo: ${repos.map((r) => r.github).join(", ")}`);
    const repo = repos.find((r) => r.github.toLowerCase() === name.toLowerCase());
    if (!repo) throw new Error(`${name} is not one of this project's repos`);
    if (repo.state === "not linked") throw new Error(`${repo.github} is not checked out on this computer; ask the user to link it on the Project page`);
    if (repo.state === "read only") throw new Error(`${repo.github} has no factory/ folder, so it is read only; you may read it, not change it`);
    return { repo: repo.path, name: repo.github };
  }

  private async start(
    title: string,
    brief: string,
    name?: string,
    link?: { change?: unknown; after?: unknown },
    station?: Station,
    context?: unknown,
  ): Promise<string> {
    const stop = this.stopped();
    if (stop) return `not started: the factory is stopped, ${stop}`;
    let where: Where;
    let task = brief;
    try {
      const at = { ...this.where(name), change: changeName(link?.change) };
      const parts = this.sessions
        .list()
        .filter((t) => t.change && t.change === at.change)
        .map((t) => ({ repo: t.name, branch: t.branch, after: t.after }));
      where = { ...at, after: afterRepos(link?.after, at.change, at.name ?? "", parts) };
      task = brief + pickContext(this.project, context);
    } catch (err) {
      return `not started: ${(err as Error).message}`;
    }
    const max = this.project.threads.max_parallel ?? Infinity;
    const open = this.sessions.list().length;
    if (open >= max) return `not started: ${open} threads are open (max_parallel ${max}); stop or finish one first`;
    const trio = trioBlock(this.sessions.repo, this.project);
    if (trio) return `not started: ${trio}`;
    const dup = await this.sessions.duplicate(`${title}\n\n${brief}`, undefined, undefined, where.repo);
    if (dup) return `not started: ${dup}`;
    if ((this.project.threads.approval === "ask" || this.outside()) && !(await this.approve(title, task))) return "not started: the user declined this thread";
    const agent = station ? readConfig(where.repo ?? this.sessions.repo).stations[station] : undefined;
    const id = await this.sessions
      .start(
        `${title}

${task}`,
        agent ?? this.project.agent,
        this.servers(),
        agent ? undefined : this.project.model,
        undefined,
        where,
      )
      .catch((err: Error) => err);
    if (id instanceof Error) return `not started: ${id.message}`;
    this.started.add(id);
    const thread = this.sessions.list().find((t) => t.id === id);
    return JSON.stringify({ id, branch: thread?.branch, state: thread?.state });
  }
}
