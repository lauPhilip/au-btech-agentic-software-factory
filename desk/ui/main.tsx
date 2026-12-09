// Factory Desk UI entry: a retro desktop with the Sessions, Agent or Diff and checks, and Terminal windows tiled above the start bar, fed by the Desk server's WebSocket.
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/pixelify-sans/400.css";
import "@fontsource/pixelify-sans/600.css";
import "@fontsource/vt323/400.css";
import "@fontsource/press-start-2p/400.css";
import "./desk.scss";
import { useDesk } from "./state.ts";
import { SessionsWindow, StartBar, TerminalWindow } from "./windows.tsx";
import { AgentWindow } from "./AgentWindow.tsx";
import { ReviewWindow } from "./ReviewWindow.tsx";

const TABS = ["Agent", "Diff and checks"] as const;

function App() {
  const [state, send] = useDesk();
  const [selected, select] = useState<string>();
  const [tab, setTab] = useState<(typeof TABS)[number]>("Agent");
  const session = selected ? state.sessions[selected] : undefined;
  return (
    <div className="desk">
      <main className="desktop">
        <SessionsWindow state={state} selected={selected} select={select} send={send} />
        <div className="tabs" role="tablist" aria-label="Session view">
          {TABS.map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className="tabs__tab" onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </div>
        {tab === "Diff and checks" && session ? <ReviewWindow session={session} send={send} /> : <AgentWindow session={session} send={send} />}
        <TerminalWindow session={session} />
      </main>
      <StartBar state={state} />
    </div>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<StrictMode><App /></StrictMode>);
