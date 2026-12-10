// Desk UI state: folds the server's events into one view per session (status, transcript of messages, tool calls, plans and permission requests), plus the hook that feeds it from the Wizard window bridge or, in a browser, a WebSocket.
import { useEffect, useReducer, useRef } from "react";
import type { PermissionOption, PlanEntry, SessionUpdate, ToolCallContent, ToolKind } from "@agentclientprotocol/sdk";

export interface DeskEvent {
  type: string;
  session?: string;
  data?: unknown;
}

export type Item =
  | { kind: "message"; role: "user" | "agent" | "thought"; text: string }
  | { kind: "tool"; id: string; title: string; tool?: ToolKind; status: string; output: string; paths: string[] }
  | { kind: "permission"; id: string; title: string; reason: string; options: PermissionOption[]; answer?: string; auto: boolean };

export interface FileChange {
  path: string;
  status: "added" | "modified" | "deleted";
  zone: string;
  level: number;
  committed: boolean;
  oldText: string;
  newText: string;
}

export interface Checks {
  ok: boolean;
  results: { name: string; ok: boolean; details: string[] }[];
}

export interface Proposal {
  path: string;
  status: string;
  text: string;
}

export interface Zone {
  name: string;
  paths: string[];
  level: number;
  owner: string;
  legacy?: boolean;
  gates: string[];
}

export interface Connector {
  name: string;
  description: string;
  owner: string;
  environment: string;
  server: { package: string; version: string };
  tools: Record<"read" | "write" | "irreversible" | "deny", string[]>;
  added: boolean;
}

export interface FactoryView {
  autonomy: { default_level: number; zones: Zone[] } | null;
  connectors: Connector[];
}

export interface SessionView {
  id: string;
  branch: string;
  prompt: string;
  status: "running" | "waiting" | "stopped" | "closed";
  pending: number;
  items: Item[];
  plan: PlanEntry[];
  files?: FileChange[];
  proposals?: Proposal[];
  checks?: Checks;
  prUrl?: string;
}

export interface State {
  connected: boolean;
  repo: string;
  sessions: Record<string, SessionView>;
  factory?: FactoryView;
  error?: string;
}

export type Action = DeskEvent | { type: "socket"; data: boolean };

export const initial: State = { connected: false, repo: "", sessions: {} };

type Data = Record<string, unknown>;

function update(state: State, session: string, change: (s: SessionView) => Partial<SessionView>): State {
  const current = state.sessions[session] ?? { id: session, branch: "", prompt: "", status: "running", pending: 0, items: [], plan: [] };
  return { ...state, sessions: { ...state.sessions, [session]: { ...current, ...change(current) } } };
}

export function contentText(content: ToolCallContent[] | null | undefined): string {
  return (content ?? [])
    .map((c) => {
      if (c.type === "content" && c.content.type === "text") return c.content.text;
      if (c.type === "diff") return `edited ${c.path}`;
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

function say(items: Item[], role: "user" | "agent" | "thought", text: string): Item[] {
  const last = items.at(-1);
  if (last?.kind === "message" && last.role === role && role !== "user") return [...items.slice(0, -1), { ...last, text: last.text + text }];
  return [...items, { kind: "message", role, text }];
}

export function applyUpdate(s: SessionView, u: SessionUpdate): Partial<SessionView> {
  switch (u.sessionUpdate) {
    case "agent_message_chunk":
    case "agent_thought_chunk":
      if (u.content.type !== "text") return {};
      return { items: say(s.items, u.sessionUpdate === "agent_message_chunk" ? "agent" : "thought", u.content.text) };
    case "tool_call":
      return {
        items: [
          ...s.items,
          {
            kind: "tool",
            id: u.toolCallId,
            title: u.title,
            tool: u.kind ?? undefined,
            status: u.status ?? "pending",
            output: contentText(u.content),
            paths: (u.locations ?? []).map((l) => l.path),
          },
        ],
      };
    case "tool_call_update":
      return {
        items: s.items.map((i) =>
          i.kind === "tool" && i.id === u.toolCallId
            ? {
                ...i,
                title: u.title ?? i.title,
                status: u.status ?? i.status,
                output: [i.output, contentText(u.content)].filter(Boolean).join("\n"),
                paths: u.locations ? u.locations.map((l) => l.path) : i.paths,
              }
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
  const toolCall = (data.toolCall ?? {}) as { title?: string; name?: string };
  const verdict = (auto ? data : data.verdict ?? {}) as { reason?: string };
  return {
    kind: "permission",
    id: String(data.id ?? data.optionId ?? Math.random()),
    title: toolCall.title ?? toolCall.name ?? "tool call",
    reason: verdict.reason ?? "",
    options: (data.options as PermissionOption[] | undefined) ?? [],
    answer: auto ? String(data.optionId) : undefined,
    auto,
  };
}

export function reduce(state: State, action: Action): State {
  const data = (action.data ?? {}) as Data;
  if (action.type === "socket") return { ...state, connected: action.data as boolean };
  if (action.type === "error") return { ...state, error: String(action.data) };
  if (action.type === "factory") return { ...state, factory: action.data as FactoryView };
  if (action.type === "hello") {
    const known = (data.sessions as { id: string; branch: string }[] | undefined) ?? [];
    const next: State = { ...state, repo: String(data.repo ?? ""), error: undefined };
    return known.reduce<State>((s, k) => update(s, k.id, () => ({ branch: k.branch })), next);
  }
  if (!("session" in action) || !action.session) return state;
  const id = action.session;
  switch (action.type) {
    case "session.started":
      return update(state, id, (s) => ({
        branch: String(data.branch),
        prompt: String(data.prompt),
        status: "running",
        items: say(s.items, "user", String(data.prompt)),
      }));
    case "session.prompt":
      return update(state, id, (s) => ({ status: "running", items: say(s.items, "user", String(data.prompt)) }));
    case "agent.update":
      return update(state, id, (s) => applyUpdate(s, data as unknown as SessionUpdate));
    case "permission.request":
      return update(state, id, (s) => ({ pending: s.pending + 1, status: "waiting", items: [...s.items, permission(data, false)] }));
    case "permission.auto":
      return update(state, id, (s) => ({ items: [...s.items, permission(data, true)] }));
    case "permission.answer":
      return update(state, id, (s) => ({
        pending: Math.max(0, s.pending - 1),
        status: "running",
        items: s.items.map((i) => (i.kind === "permission" && i.id === data.id ? { ...i, answer: String(data.optionId ?? "cancelled") } : i)),
      }));
    case "review":
      return update(state, id, () => ({
        files: (data.files as FileChange[] | undefined) ?? [],
        proposals: (data.proposals as Proposal[] | undefined) ?? [],
      }));
    case "proposal.decided":
      return update(state, id, (s) => ({
        status: "running",
        proposals: s.proposals?.map((p) => (p.path === data.path ? { ...p, status: String(data.status) } : p)),
        items: say(s.items, "user", `Proposal ${String(data.status)}: ${String(data.path)}${data.note ? ` (${String(data.note)})` : ""}`),
      }));
    case "checks":
      return update(state, id, () => ({ checks: data as unknown as Checks }));
    case "pr.opened":
      return update(state, id, () => ({ prUrl: String(data.url) }));
    case "agent.stop":
      return update(state, id, () => ({ status: "stopped" }));
    case "session.closed":
      return update(state, id, () => ({ status: "closed", pending: 0 }));
    default:
      return state;
  }
}

const LOCAL = ["permission.answer", "session.prompt"];

interface Bridge {
  send(event: DeskEvent): void;
  onEvent(listener: (event: DeskEvent) => void): void;
}

const bridge = (globalThis as { wizard?: Bridge }).wizard;

export function useDesk(): [State, (e: DeskEvent) => void] {
  const [state, dispatch] = useReducer(reduce, initial);
  const socket = useRef<WebSocket | null>(null);
  useEffect(() => {
    if (bridge) {
      bridge.onEvent(dispatch);
      dispatch({ type: "socket", data: true });
      return;
    }
    let retry: ReturnType<typeof setTimeout>;
    const open = () => {
      const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
      socket.current = ws;
      ws.onopen = () => dispatch({ type: "socket", data: true });
      ws.onmessage = (m) => dispatch(JSON.parse(m.data) as DeskEvent);
      ws.onclose = () => {
        dispatch({ type: "socket", data: false });
        retry = setTimeout(open, 2000);
      };
    };
    open();
    return () => {
      clearTimeout(retry);
      if (socket.current) socket.current.onclose = null;
      socket.current?.close();
    };
  }, []);
  const send = (e: DeskEvent) => {
    if (bridge) bridge.send(e);
    else socket.current?.send(JSON.stringify(e));
    if (LOCAL.includes(e.type)) dispatch(e);
  };
  return [state, send];
}
