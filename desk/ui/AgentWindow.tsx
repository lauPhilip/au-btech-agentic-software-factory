// Agent window: the session's transcript (prompts, agent messages, tool calls with status, permission requests and the zone gate's automatic answers), its plan, and controls to answer, follow up, stop and close.
import { useEffect, useRef, useState } from "react";
import type { DeskEvent, Item, SessionView } from "./state.ts";
import { Window } from "./windows.tsx";

const STATUS: Record<string, string> = { pending: "…", in_progress: "▶", completed: "✓", failed: "✗" };

function Entry(props: { item: Item; session: string; send: (e: DeskEvent) => void }) {
  const { item } = props;
  if (item.kind === "message") {
    return <li className={`entry entry--${item.role}`}>{item.text}</li>;
  }
  if (item.kind === "tool") {
    return (
      <li className={`entry entry--tool ${item.status === "failed" ? "error" : ""}`}>
        <span aria-label={item.status}>{STATUS[item.status] ?? "·"}</span> {item.title}
        {item.paths.length > 0 && <span className="entry__paths"> {item.paths.join(", ")}</span>}
      </li>
    );
  }
  const answer = (optionId?: string) =>
    props.send({ type: "permission.answer", session: props.session, data: { id: item.id, optionId } });
  return (
    <li className={`entry entry--permission ${item.auto ? "entry--auto" : ""}`}>
      <strong>{item.auto ? "Zone gate answered" : "Permission needed"}:</strong> {item.title}
      {item.reason && <div className="label">{item.reason}</div>}
      {item.answer ? (
        <div className="label">Answer: {item.options.find((o) => o.optionId === item.answer)?.name ?? item.answer}</div>
      ) : (
        <div className="entry__actions">
          {item.options.map((o) => (
            <button key={o.optionId} className="button" type="button" onClick={() => answer(o.optionId)}>
              {o.name}
            </button>
          ))}
          <button className="button" type="button" onClick={() => answer()}>
            Cancel
          </button>
        </div>
      )}
    </li>
  );
}

export function AgentWindow(props: { session?: SessionView; send: (e: DeskEvent) => void }) {
  const [followUp, setFollowUp] = useState("");
  const end = useRef<HTMLLIElement>(null);
  const s = props.session;
  const count = s?.items.length ?? 0;
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [count]);
  if (!s) {
    return (
      <Window title="Agent" active={false} className="agent">
        <p>Start a session or pick one from the list. Each session runs in its own git worktree and branch.</p>
      </Window>
    );
  }
  const live = s.status === "running" || s.status === "waiting";
  const send = () => {
    props.send({ type: "session.prompt", session: s.id, data: { prompt: followUp } });
    setFollowUp("");
  };
  return (
    <Window title={`Agent · ${s.branch}`} className="agent">
      {s.plan.length > 0 && (
        <ol className="plan" aria-label="Agent plan">
          {s.plan.map((p, i) => (
            <li key={i} className={`plan--${p.status}`}>
              {STATUS[p.status] ?? "·"} {p.content}
            </li>
          ))}
        </ol>
      )}
      <ul className="list transcript" aria-label="Transcript" aria-live="polite">
        {s.items.map((item, i) => (
          <Entry key={i} item={item} session={s.id} send={props.send} />
        ))}
        <li ref={end} aria-hidden="true" />
      </ul>
      <div className="agent__controls">
        <label className="label" htmlFor="follow-up">
          Follow up
        </label>
        <input id="follow-up" className="field" value={followUp} onChange={(e) => setFollowUp(e.target.value)} disabled={live || s.status === "closed"} />
        <button className="button" type="button" onClick={send} disabled={live || !followUp.trim() || s.status === "closed"}>
          Send
        </button>
        <button className="button" type="button" onClick={() => props.send({ type: "session.cancel", session: s.id })} disabled={!live}>
          Stop
        </button>
        <button className="button" type="button" onClick={() => props.send({ type: "session.close", session: s.id })} disabled={s.status === "closed"}>
          Close session
        </button>
      </div>
    </Window>
  );
}
