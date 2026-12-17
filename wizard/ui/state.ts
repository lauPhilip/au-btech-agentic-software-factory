// Factory Wizard UI state: folds the main process's events into the project list, the lead chat (with thread approval cards and reports)
// and one view per thread (state, transcript, plan, review), the agents with their sign-in status and local models, plus a small store that the Lit components subscribe to. Labels for the views are in labels.ts, one conversation's events in conversation.ts.
import { reduceBrake } from "./brake.ts";
import type { AgentStatusView, DeskEvent, GitHubView, ProjectView, SetupItemView, State, ThreadState } from "./types.ts";
import { reduceDeliver } from "./deliver.ts";
import { reduceReplay } from "./replay.ts";

import { conversation, update, type Data } from "./conversation.ts";

export { addTurn } from "./conversation.ts";
export { agentLabel, agentOption, agentReady, githubText, LABELS, leadBlocker, signInText, stateLabel, usageLabel } from "./labels.ts";
export const initial: State = { connected: false, repo: "", projects: [], leads: {}, threads: {}, approvals: [] };

const STORED: Record<string, keyof State | undefined> = {
  models: "models",
  setup: "setup",
  choices: "choices",
  factory: "factory",
  metrics: "metrics",
  morning: "morning",
  triggers: "triggers",
  update: "update",
  background: "background",
  install: "install",
  context: "context",
};

export function reduce(state: State, event: DeskEvent): State {
  const data = (event.data ?? {}) as Data;
  if (["replay.runs", "replay.started", "replay.done"].includes(event.type)) return { ...state, replay: reduceReplay(state.replay, event) };
  if (["deliver", "deliver.running", "deliver.ask", "deliver.answer", "deliver.result"].includes(event.type))
    return { ...state, deliver: reduceDeliver(state.deliver, event) };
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
      return {
        ...state,
        agents: state.agents?.map((a) => (a.name === one.name ? one : a)),
        signingIn: state.signingIn === one.name ? undefined : state.signingIn,
      };
    }
    case "signout.warning":
      return {
        ...state,
        error: `Nobody has used this computer for a while. The Wizard signs out of your agents in ${Math.ceil(Number(data.seconds) / 60)} min. Move the mouse to stay signed in.`,
      };
    case "signout.done":
      return {
        ...state,
        error: `Signed out of your agents ${data.reason === "lock" ? "because the screen locked" : `after ${String(data.minutes)} min of no use`}. Sign in again on the Settings page.`,
        agents: state.agents?.map((a) => (a.local ? a : { ...a, state: "unauthenticated", accounts: [] })),
      };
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
      return {
        ...state,
        projects: state.projects.map((p) => (p.name === data.name ? { ...p, agent: data.agent === undefined ? undefined : String(data.agent) } : p)),
      };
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
      const next: State = {
        ...state,
        repo: String(data.repo ?? ""),
        origin: data.origin ? String(data.origin) : undefined,
        projects,
        project: state.project ?? projects[0]?.name,
        setup,
        log,
        error: undefined,
      };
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
