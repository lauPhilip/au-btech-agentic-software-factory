// Shared Desk windows: the bevelled Window frame, the Sessions window, the read-only Terminal that replays the agent's commands with xterm.js, and the start bar.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import logo from "../../brand/logo/twin-stacks.svg";
import type { DeskEvent, SessionView, State } from "./state.ts";

export function Window(props: { title: string; active?: boolean; children: ReactNode; className?: string }) {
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

export function SessionsWindow(props: { state: State; selected?: string; select: (id: string) => void; send: (e: DeskEvent) => void }) {
  const [prompt, setPrompt] = useState("");
  const sessions = Object.values(props.state.sessions);
  const start = () => {
    if (!prompt.trim()) return;
    props.send({ type: "session.start", data: { prompt } });
    setPrompt("");
  };
  return (
    <Window title="Sessions" className="sessions">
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

export function terminalText(session?: SessionView): string {
  const lines: string[] = [];
  for (const item of session?.items ?? []) {
    if (item.kind !== "tool" || item.tool !== "execute") continue;
    lines.push(`\x1b[1m$ ${item.title}\x1b[0m`, ...item.output.split("\n").filter(Boolean), `[${item.status}]`, "");
  }
  return lines.join("\r\n");
}

export function TerminalWindow(props: { session?: SessionView }) {
  const host = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  useEffect(() => {
    if (!host.current) return;
    const t = new Terminal({
      disableStdin: true,
      convertEol: true,
      fontFamily: "VT323, monospace",
      fontSize: 18,
      theme: { background: "#1B2A1E", foreground: "#D9E8A8", cursor: "#1B2A1E" },
    });
    const fit = new FitAddon();
    t.loadAddon(fit);
    t.open(host.current);
    fit.fit();
    const observer = new ResizeObserver(() => fit.fit());
    observer.observe(host.current);
    term.current = t;
    return () => {
      observer.disconnect();
      t.dispose();
    };
  }, []);
  const text = terminalText(props.session);
  useEffect(() => {
    term.current?.reset();
    term.current?.write(text || "No commands yet. Commands the agent runs show here.");
  }, [text]);
  return (
    <Window title="Terminal" active={false} className="terminal">
      <div className="terminal__screen" ref={host} />
    </Window>
  );
}

export function StartBar(props: { state: State }) {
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
