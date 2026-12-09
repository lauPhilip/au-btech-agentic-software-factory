// Factory Desk UI: a retro desktop with a start bar and tiled windows, fed by the Desk server's WebSocket. This version has the Sessions window; agent, diff and review windows follow.
import { StrictMode, useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import logo from "../../brand/logo/twin-stacks.svg";
import "@fontsource/pixelify-sans/400.css";
import "@fontsource/pixelify-sans/600.css";
import "@fontsource/vt323/400.css";
import "@fontsource/press-start-2p/400.css";
import "./desk.scss";

interface DeskEvent {
  type: string;
  session?: string;
  data?: unknown;
}

interface SessionView {
  id: string;
  branch: string;
  prompt: string;
  status: "running" | "waiting" | "stopped" | "closed";
  pending: number;
  events: DeskEvent[];
}

interface State {
  connected: boolean;
  repo: string;
  sessions: Record<string, SessionView>;
  error?: string;
}

type Action = DeskEvent | { type: "socket"; data: boolean };

const initial: State = { connected: false, repo: "", sessions: {} };

function update(state: State, session: string, change: (s: SessionView) => Partial<SessionView>): State {
  const current = state.sessions[session] ?? { id: session, branch: "", prompt: "", status: "running", pending: 0, events: [] };
  return { ...state, sessions: { ...state.sessions, [session]: { ...current, ...change(current) } } };
}

export function reduce(state: State, action: Action): State {
  const data = (action.data ?? {}) as Record<string, unknown>;
  if (action.type === "socket") return { ...state, connected: action.data as boolean };
  if (action.type === "error") return { ...state, error: String(action.data) };
  if (action.type === "hello") {
    const known = (data.sessions as { id: string; branch: string }[] | undefined) ?? [];
    const next: State = { ...state, repo: String(data.repo ?? ""), error: undefined };
    return known.reduce<State>((s, k) => update(s, k.id, () => ({ branch: k.branch })), next);
  }
  if (!("session" in action) || !action.session) return state;
  const withEvent = update(state, action.session, (s) => ({ events: [...s.events, action] }));
  switch (action.type) {
    case "session.started":
      return update(withEvent, action.session, () => ({ branch: String(data.branch), prompt: String(data.prompt), status: "running" }));
    case "permission.request":
      return update(withEvent, action.session, (s) => ({ pending: s.pending + 1, status: "waiting" }));
    case "permission.answer":
      return update(withEvent, action.session, (s) => ({ pending: Math.max(0, s.pending - 1), status: "running" }));
    case "agent.stop":
      return update(withEvent, action.session, () => ({ status: "stopped" }));
    case "session.closed":
      return update(withEvent, action.session, () => ({ status: "closed", pending: 0 }));
    default:
      return withEvent;
  }
}

function useDesk(): [State, (e: DeskEvent) => void] {
  const [state, dispatch] = useReducer(reduce, initial);
  const socket = useRef<WebSocket | null>(null);
  useEffect(() => {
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
    socket.current?.send(JSON.stringify(e));
    if (e.type === "permission.answer") dispatch(e);
  };
  return [state, send];
}

function Window(props: { title: string; active?: boolean; children: ReactNode; className?: string }) {
  return (
    <section className={`window ${props.active === false ? "window--inactive" : ""} ${props.className ?? ""}`} aria-label={props.title}>
      <header className="window__title">
        <img src={logo} width={18} height={18} alt="" />
        <h2>{props.title}</h2>
      </header>
      <div className="window__body">{props.children}</div>
    </section>
  );
}

function SessionsWindow(props: { state: State; selected?: string; select: (id: string) => void; send: (e: DeskEvent) => void }) {
  const [prompt, setPrompt] = useState("");
  const sessions = Object.values(props.state.sessions);
  const start = () => {
    if (!prompt.trim()) return;
    props.send({ type: "session.start", data: { prompt } });
    setPrompt("");
  };
  return (
    <Window title="Sessions">
      <label className="label" htmlFor="prompt">
        New session: describe the change or paste an issue
      </label>
      <textarea id="prompt" className="field" rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
      <button className="button" type="button" onClick={start} disabled={!props.state.connected || !prompt.trim()}>
        Start agent
      </button>
      <ul className="list" aria-label="Agent sessions">
        {sessions.length === 0 && <li>No sessions yet</li>}
        {sessions.map((s) => (
          <li key={s.id}>
            <button type="button" aria-current={props.selected === s.id} onClick={() => props.select(s.id)}>
              {s.branch || s.id.slice(0, 8)} · {s.status}
              {s.pending > 0 && <span className="badge"> ? {s.pending}</span>}
            </button>
          </li>
        ))}
      </ul>
    </Window>
  );
}

function SessionWindow(props: { session?: SessionView; send: (e: DeskEvent) => void }) {
  const s = props.session;
  if (!s) {
    return (
      <Window title="Agent" active={false}>
        <p>Start a session or pick one from the list. Each session runs in its own git worktree and branch.</p>
      </Window>
    );
  }
  return (
    <Window title={`Agent · ${s.branch}`}>
      <p className="label">{s.prompt}</p>
      <ul className="list" aria-label="Session events">
        {s.events.map((e, i) => (
          <li key={i}>{e.type}</li>
        ))}
      </ul>
      <div>
        <button className="button" type="button" onClick={() => props.send({ type: "session.cancel", session: s.id })} disabled={s.status !== "running" && s.status !== "waiting"}>
          Stop
        </button>{" "}
        <button className="button" type="button" onClick={() => props.send({ type: "session.close", session: s.id })} disabled={s.status === "closed"}>
          Close session
        </button>
      </div>
    </Window>
  );
}

function StartBar(props: { state: State }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  return (
    <footer className="startbar">
      <span className="startbar__brand">
        <img src={logo} width={36} height={36} alt="Factory Desk" />
        FACTORY DESK
      </span>
      <span className="label">{props.state.repo}</span>
      {props.state.error && <span className="error">{props.state.error}</span>}
      <span className="startbar__status">
        <span className={props.state.connected ? "ok" : "error"}>{props.state.connected ? "● online" : "● offline"}</span>{" "}
        {now.toTimeString().slice(0, 5)}
      </span>
    </footer>
  );
}

function App() {
  const [state, send] = useDesk();
  const [selected, select] = useState<string>();
  return (
    <div className="desk">
      <main className="desktop">
        <SessionsWindow state={state} selected={selected} select={select} send={send} />
        <SessionWindow session={selected ? state.sessions[selected] : undefined} send={send} />
      </main>
      <StartBar state={state} />
    </div>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<StrictMode><App /></StrictMode>);
