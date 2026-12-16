// Factory Wizard UI state: folds the main process's events into the project list, the lead chat (with thread approval cards and reports)
// and one view per thread (state, transcript, plan, review), the agents with their sign-in status and local models, plus a small store that the Lit components subscribe to.
import { reduceBrake } from "./brake.ts";
import type { PermissionOption, SessionUpdate } from "@agentclientprotocol/sdk";
import type { AgentStatusView, ConversationView, Usage, DeskEvent, GitHubView, LocalModelsView, FileChange, Finding, Item, Checks, Proposal, ProjectView, SetupItemView, State, ThreadState } from "./types.ts";
import { action, why, type Verdict } from "./approve.ts";
import { reduceDeliver } from "./deliver.ts";
import { reduceReplay } from "./replay.ts";
import { budgetText } from "./blocked.ts";
import { contentText, say } from "./text.ts";

export { contentText } from "./text.ts";

export const initial: State = { connected: false, repo: "", projects: [], leads: {}, threads: {}, approvals: [] };

type Data = Record<string, unknown>;
type Pool = "leads" | "threads";

function blank(id: string): ConversationView {
  return { id, title: "", branch: "", prompt: "", state: "queued", pending: 0, items: [], plan: [] };
}

function update(state: State, pool: Pool, id: string, change: (c: ConversationView) => Partial<ConversationView>): State {
  const current = state[pool][id] ?? blank(id);
  return { ...state, [pool]: { ...state[pool], [id]: { ...current, ...change(current) } } };
}

export function applyUpdate(c: ConversationView, u: SessionUpdate): Partial<ConversationView> {
  switch (u.sessionUpdate) {
    case "agent_message_chunk":
    case "agent_thought_chunk":
      if (u.content.type !== "text") return {};
      return { items: say(c.items, u.sessionUpdate === "agent_message_chunk" ? "agent" : "thought", u.content.text) };
    case "tool_call": {
      const paths = (u.locations ?? []).map((l) => l.path);
      const tool: Item = { kind: "tool", id: u.toolCallId, title: u.title, tool: u.kind ?? undefined, status: u.status ?? "pending", output: contentText(u.content), paths };
      return { items: [...c.items, tool] };
    }
    case "tool_call_update":
      return {
        items: c.items.map((i) =>
          i.kind === "tool" && i.id === u.toolCallId
            ? { ...i, title: u.title ?? i.title, status: u.status ?? i.status, output: [i.output, contentText(u.content)].filter(Boolean).join("\n"), paths: u.locations ? u.locations.map((l) => l.path) : i.paths }
            : i,
        ),
      };
    case "plan":
      return { plan: u.entries };
    default:
      return {};
  }
}

function permission(data: Data, auto: boolean): Item {
  const toolCall = (data.toolCall ?? {}) as { title?: string; name?: string; kind?: string };
  const verdict = (auto ? data : (data.verdict ?? {})) as Verdict;
  return {
    kind: "permission",
    id: String(data.id ?? data.optionId ?? Math.random()),
    title: toolCall.title ?? toolCall.name ?? "tool call",
    ask: `The agent wants to ${action(toolCall.kind)}`,
    why: why(verdict, toolCall.kind),
    reason: verdict.reason ?? "",
    options: (data.options as PermissionOption[] | undefined) ?? [],
    answer: auto ? String(data.optionId) : undefined,
    auto,
  };
}

function agentOf(data: Data): { agent?: string; local: boolean } {
  return { agent: data.agent === undefined ? undefined : String(data.agent), local: data.local === true };
}

export function agentLabel(c: { agent?: string; local?: boolean }): string {
  return c.agent ? `${c.agent}${c.local ? " (local model)" : ""}` : "";
}

export function signInText(a: AgentStatusView, models?: LocalModelsView): string {
  if (a.error) return `Could not start: ${a.error}`;
  if (a.state === "checking") return "Checking…";
  if (a.local) return models?.ollama || models?.lmstudio ? "Model server is running." : "No model server found. Install Ollama from ollama.com.";
  if (a.state === "authenticated") return a.accounts.length > 0 ? `Signed in as ${a.accounts.join(", ")}.` : "Signed in.";
  if (a.state === "not_required") return "Ready, no sign-in needed.";
  return a.state === "unauthenticated" ? "Not signed in." : "Sign-in status unknown.";
}

export function githubText(g?: GitHubView): string {
  if (!g) return "Checking…";
  if (!g.installed) return "GitHub CLI not found. Install it from cli.github.com, then press Check again.";
  if (g.signedIn) return `Signed in as ${g.account ?? "your GitHub account"}.`;
  return `Not signed in${g.error ? ` (${g.error})` : ""}. The lead and threads need this to open issues and pull requests.`;
}

export function agentReady(a: AgentStatusView, models?: LocalModelsView): boolean {
  if (a.error || a.state === "checking") return false;
  return a.local ? !!(models?.ollama || models?.lmstudio) : a.state !== "unauthenticated";
}

export function agentState(a: AgentStatusView, models?: LocalModelsView): string {
  if (a.state === "checking") return "checking";
  if (a.error) return "can't start";
  if (a.local) return agentReady(a, models) ? "ready" : "no model server";
  if (a.state === "authenticated") return "signed in";
  if (a.state === "not_required") return "ready";
  return a.state === "unauthenticated" ? "not signed in" : "status unknown";
}

export function agentOption(a: AgentStatusView, models?: LocalModelsView): string {
  return `${a.name}${a.default ? " (default)" : ""} · ${agentState(a, models)}`;
}

export function leadBlocker(state: State, project?: string): string | undefined {
  const name = state.projects.find((p) => p.name === project)?.agent ?? state.agents?.find((a) => a.default)?.name;
  const a = state.agents?.find((x) => x.name === name);
  if (!a || a.state === "checking" || agentReady(a, state.models)) return undefined;
  return `Set up ${a.name} on the Project page first.`;
}

export function addTurn(usage: Usage | undefined, data: Data): Usage {
  const tokens = (data.tokens as { total?: number } | undefined)?.total ?? 0;
  const before = usage ?? { seconds: 0, tokens: 0, turns: 0 };
  return { ...before, seconds: before.seconds + Number(data.seconds ?? 0), tokens: before.tokens + tokens, turns: before.turns + 1 };
}

function costOf(c: ConversationView, data: Data): Partial<ConversationView> {
  const cost = data.sessionUpdate === "usage_update" ? (data.cost as Usage["cost"] | null | undefined) : undefined;
  return cost ? { usage: { ...(c.usage ?? { seconds: 0, tokens: 0, turns: 0 }), cost: { amount: cost.amount, currency: cost.currency } } } : {};
}

export function usageLabel(u: Usage | undefined): string {
  if (!u || u.turns === 0) return "";
  const tokens = u.tokens >= 1000 ? `${Math.round(u.tokens / 1000)}k tokens` : u.tokens > 0 ? `${u.tokens} tokens` : "";
  const time = u.seconds >= 60 ? `${Math.round(u.seconds / 60)} min` : `${Math.round(u.seconds)} s`;
  const money = u.cost ? `${u.cost.amount.toFixed(2)} ${u.cost.currency}` : "";
  return [tokens, time, money].filter(Boolean).join(", ");
}

export function stateLabel(c: { state: ThreadState; quiet?: number }): string {
  const quiet = c.quiet && c.state === "working" ? `, no reply for ${c.quiet >= 60 ? `${Math.round(c.quiet / 60)} min` : `${c.quiet} s`}` : "";
  return `${LABELS[c.state]}${quiet}`;
}

function conversation(state: State, pool: Pool, id: string, type: string, data: Data): State {
  switch (type) {
    case "session.started":
      return update(state, pool, id, (c) => ({ branch: String(data.branch), prompt: String(data.prompt), title: String(data.prompt).split("\n")[0], ...agentOf(data), budget: data.budget as ConversationView["budget"], items: say(c.items, "user", String(data.prompt)) }));
    case "thread.queued":
      return update(state, pool, id, () => ({ branch: String(data.branch), prompt: String(data.prompt), title: String(data.prompt).split("\n")[0], state: "queued" }));
    case "session.prompt":
    case "prompt":
      return update(state, pool, id, (c) => ({ gap: undefined, state: pool === "leads" ? "working" : c.state, items: say(c.items, "user", String(data.prompt ?? data.text)) }));
    case "agent.stop":
      return update(state, pool, id, (c) => ({ quiet: undefined, state: pool === "leads" ? "idle" : c.state }));
    case "agent.update":
      return update(state, pool, id, (c) => ({ ...applyUpdate(c, data as unknown as SessionUpdate), ...costOf(c, data), quiet: undefined }));
    case "agent.usage":
      return update(state, pool, id, (c) => ({ usage: addTurn(c.usage, data) }));
    case "agent.waiting":
      return update(state, pool, id, () => ({ quiet: Number(data.seconds) }));
    case "agent.timeout":
      return update(state, pool, id, (c) => ({ quiet: undefined, items: [...c.items, { kind: "report", text: `No answer from the agent in ${Number(data.seconds ?? Number(data.minutes) * 60) >= 60 ? `${String(data.minutes)} minutes` : `${String(data.seconds)} seconds`}, so the Wizard stopped this turn. A local model may be too slow on this machine.` }] }));
    case "permission.request":
      return update(state, pool, id, (c) => ({ pending: c.pending + 1, items: [...c.items, permission(data, false)] }));
    case "permission.auto":
      return update(state, pool, id, (c) => ({ items: [...c.items, permission(data, true)] }));
    case "permission.answer":
      return update(state, pool, id, (c) => ({
        pending: Math.max(0, c.pending - 1),
        items: c.items.map((i) => (i.kind === "permission" && i.id === data.id ? { ...i, answer: String(data.optionId ?? "cancelled") } : i)),
      }));
    case "thread.state":
      return update(state, pool, id, () => ({ state: data.state as ThreadState }));
    case "report":
      if (typeof data.thread !== "string") return update(state, pool, id, (c) => ({ items: [...c.items, { kind: "report", text: String(data.text) }] }));
      return update(state, pool, id, (c) => ({ items: [...c.items.filter((i) => !(i.kind === "report" && i.thread === data.thread)), { kind: "report", text: String(data.text), thread: data.thread as string }] }));
    case "review":
      return update(state, pool, id, () => ({ files: (data.files as FileChange[] | undefined) ?? [], proposals: (data.proposals as Proposal[] | undefined) ?? [] }));
    case "proposal.decided":
      return update(state, pool, id, (c) => ({ proposals: c.proposals?.map((p) => (p.path === data.path ? { ...p, status: String(data.status) } : p)) }));
    case "checks":
      return update(state, pool, id, () => ({ checks: data as unknown as Checks }));
    case "repair.try":
      return update(state, pool, id, (c) => ({ gap: undefined, items: [...c.items, { kind: "report", text: `Checks failed (${(data.failed as string[]).join(", ")}). The Wizard sent them back to the agent, try ${String(data.try)} of ${String(data.of)}.` }] }));
    case "repair.stop":
      return update(state, pool, id, (c) => ({ gap: String(data.gap), items: [...c.items, { kind: "report", text: `The Wizard stopped the repair loop: ${String(data.gap)}` }] }));
    case "budget.hit":
      return update(state, pool, id, (c) => ({ gap: budgetText(data), items: [...c.items, { kind: "report", text: `The Wizard paused this thread. ${budgetText(data)}` }] }));
    case "budget.added":
      return update(state, pool, id, (c) => ({ gap: undefined, budget: { minutes: Number(data.minutes), tokens: Number(data.tokens) }, items: [...c.items, { kind: "report", text: `Budget raised to ${String(data.minutes)} agent minutes. Send a follow-up to go on.` }] }));
    case "verify.started":
    case "verify.verdict":
      return update(state, pool, id, () => ({
        verdict: { commit: String(data.commit), verifier: String(data.verifier), verdict: data.verdict === undefined ? undefined : String(data.verdict), findings: Array.isArray(data.findings) ? (data.findings as Finding[]) : undefined },
      }));
    case "proof.checked":
      return update(state, pool, id, () => ({ proof: data as unknown as ConversationView["proof"] }));
    case "verify.screenshots":
      return update(state, pool, id, () => ({ shots: data as unknown as ConversationView["shots"] }));
    case "pr.opened":
      return update(state, pool, id, () => ({ prUrl: String(data.url) }));
    case "started":
      return update(state, pool, id, () => ({ title: String(data.project), state: "idle", ...agentOf(data) }));
    case "closed":
    case "session.closed":
      return update(state, pool, id, (c) => ({ pending: 0, state: c.state === "done" ? "done" : "stopped" }));
    default:
      return state;
  }
}

const STORED: Record<string, keyof State | undefined> = { models: "models", setup: "setup", choices: "choices", factory: "factory", metrics: "metrics", morning: "morning", triggers: "triggers", update: "update", context: "context" };

export function reduce(state: State, event: DeskEvent): State {
  const data = (event.data ?? {}) as Data;
  if (["replay.runs", "replay.started", "replay.done"].includes(event.type)) return { ...state, replay: reduceReplay(state.replay, event) };
  if (["deliver", "deliver.running", "deliver.ask", "deliver.answer", "deliver.result"].includes(event.type)) return { ...state, deliver: reduceDeliver(state.deliver, event) };
  if (event.type === "readiness.running") return { ...state, readinessRunning: true };
  if (event.type === "readiness") return { ...state, readiness: event.data as State["readiness"], readinessRunning: false };
  const key = STORED[event.type];
  if (key) return { ...state, [key]: event.data };
  switch (event.type) {
    case "socket":
      return { ...state, connected: event.data === true };
    case "window.closing":
      return { ...state, closing: true };
    case "error":
      if (event.session && state.threads[event.session]) return update(state, "threads", event.session, () => ({ error: String(event.data) }));
      return { ...state, error: String(event.data) };
    case "agents":
      return { ...state, agents: event.data as AgentStatusView[], signingIn: undefined };
    case "agents.one": {
      const one = event.data as AgentStatusView;
      return { ...state, agents: state.agents?.map((a) => (a.name === one.name ? one : a)), signingIn: state.signingIn === one.name ? undefined : state.signingIn };
    }
    case "signout.warning":
      return { ...state, error: `Nobody has used this computer for a while. The Wizard signs out of your agents in ${Math.ceil(Number(data.seconds) / 60)} min. Move the mouse to stay signed in.` };
    case "signout.done":
      return { ...state, error: `Signed out of your agents ${data.reason === "lock" ? "because the screen locked" : `after ${data.minutes} min of no use`}. Sign in again on the Project page.`, agents: state.agents?.map((a) => (a.local ? a : { ...a, state: "unauthenticated", accounts: [] })) };
    case "github":
      return { ...state, github: event.data as GitHubView, signingIn: state.signingIn === "github" ? undefined : state.signingIn };
    case "github.signin":
      return { ...state, signingIn: "github" };
    case "agents.signin":
      return { ...state, signingIn: String(data.name) };
    case "select":
      return { ...state, selected: event.session };
    case "project":
      return { ...state, project: String(data.name) };
    case "project.created":
      return { ...state, projects: [...state.projects.filter((p) => p.name !== data.name), event.data as ProjectView], project: String(data.name) };
    case "note.added": {
      const noted = { ...state, notes: (state.notes ?? 0) + 1 };
      if (!event.session || !state.threads[event.session]) return noted;
      return update(noted, "threads", event.session, (c) => ({ items: [...c.items, { kind: "report", text: `Your note: ${String(data.text)}` }] }));
    }
    case "project.agent":
      return { ...state, projects: state.projects.map((p) => (p.name === data.name ? { ...p, agent: data.agent === undefined ? undefined : String(data.agent) } : p)) };
    case "connector.tested":
      return { ...state, connectorTest: data as State["connectorTest"] };
    case "connector.keys":
      return { ...state, connectorKeys: data as State["connectorKeys"], error: undefined };
    case "project.connector":
      return { ...state, projects: state.projects.map((p) => (p.name === data.name ? { ...p, connectors: data.connectors as string[] } : p)) };
    case "hello": {
      const projects = (data.projects as ProjectView[] | undefined) ?? [];
      const known = (data.sessions as { id: string; branch: string; state?: ThreadState }[] | undefined) ?? [];
      const setup = (data.setup as SetupItemView[] | undefined) ?? state.setup;
      const log = (data.log as State["log"] | undefined) ?? state.log;
      const next: State = { ...state, repo: String(data.repo ?? ""), origin: data.origin ? String(data.origin) : undefined, projects, project: state.project ?? projects[0]?.name, setup, log, error: undefined };
      return known.reduce<State>((s, k) => update(s, "threads", k.id, () => ({ branch: k.branch, state: k.state ?? "idle" })), next);
    }
    case "thread.approval": {
      const card = { id: String(data.id), project: event.session ?? "", title: String(data.title), task: String(data.task) };
      const next = { ...state, approvals: [...state.approvals, card] };
      return state.lead ? update(next, "leads", state.lead, (c) => ({ items: [...c.items, { kind: "approval", id: card.id }] })) : next;
    }
    case "thread.approved":
      return { ...state, approvals: state.approvals.map((a) => (a.id === data.id ? { ...a, answer: data.ok === true } : a)) };
  }
  if (!event.session) return reduceBrake(state, event);
  if (event.type.startsWith("lead.")) {
    const next = event.type === "lead.started" ? { ...state, lead: event.session } : state;
    return conversation(next, "leads", event.session, event.type.slice(5), data);
  }
  return conversation(state, "threads", event.session, event.type, data);
}

export const LABELS: Record<ThreadState, string> = {
  queued: "queued",
  working: "working",
  waiting: "waiting for you",
  review: "review ready",
  blocked: "blocked",
  idle: "idle",
  done: "done",
  stopped: "stopped",
};

const LOCAL = ["deliver.answer", "permission.answer", "session.prompt", "lead.permission.answer", "select", "agents.signin", "github.signin"];

export interface Bridge {
  send(event: DeskEvent): void;
  onEvent(listener: (event: DeskEvent) => void): void;
}

export class Store {
  state: State = initial;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly bridge?: Bridge) {
    bridge?.onEvent((e) => this.apply(e));
    if (bridge) this.apply({ type: "socket", data: true });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  send(event: DeskEvent): void {
    if (event.type !== "select") this.bridge?.send(event);
    if (LOCAL.includes(event.type)) this.apply(event);
  }

  apply(event: DeskEvent): void {
    this.state = reduce(this.state, event);
    for (const listener of this.listeners) listener();
  }
}
