// Factory windows: Proposal review (station 2 gate: approve or reject what the agent proposed), the read-only Autonomy map, and the read-only Integrations list with each connector's tool classes.
import { useEffect, useState, type ReactNode } from "react";
import type { DeskEvent, FactoryView, SessionView } from "./state.ts";
import { Window } from "./windows.tsx";

export function Markdown(props: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  let table: string[][] = [];
  const flush = () => {
    if (list.length) blocks.push(<ul key={blocks.length}>{list.map((l, i) => <li key={i}>{l}</li>)}</ul>);
    if (table.length) {
      const [head, ...rows] = table;
      blocks.push(
        <table key={blocks.length} className="grid">
          <thead>
            <tr>{head.map((c, i) => <th key={i}>{c}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>
            ))}
          </tbody>
        </table>,
      );
    }
    list = [];
    table = [];
  };
  for (const line of props.text.split("\n")) {
    const heading = /^(#{1,3}) (.*)$/.exec(line);
    const item = /^\s*(?:[-*]|\d+\.) (.*)$/.exec(line);
    if (/^\|[\s-|]+\|$/.test(line)) continue;
    if (line.startsWith("|")) {
      if (list.length) flush();
      table.push(line.split("|").slice(1, -1).map((c) => c.trim()));
    } else if (item) {
      if (table.length) flush();
      list.push(item[1].replace(/\*\*/g, "").replace(/^\[([ x])\] /, (_, x) => (x === "x" ? "☒ " : "☐ ")));
    } else {
      flush();
      if (heading) blocks.push(heading[1].length === 1 ? <h3 key={blocks.length}>{heading[2]}</h3> : <h4 key={blocks.length}>{heading[2]}</h4>);
      else if (line.trim()) blocks.push(<p key={blocks.length}>{line}</p>);
    }
  }
  flush();
  return <div className="document">{blocks}</div>;
}

export function ProposalWindow(props: { session: SessionView; send: (e: DeskEvent) => void }) {
  const s = props.session;
  const [note, setNote] = useState("");
  const proposals = s.proposals ?? [];
  const p = proposals[0];
  const busy = s.status === "running" || s.status === "waiting";
  useEffect(() => {
    props.send({ type: "review.get", session: s.id });
  }, [s.id, s.status]);
  const decide = (status: "approved" | "rejected") => {
    props.send({ type: "proposal.decide", session: s.id, data: { path: p.path, status, note } });
    setNote("");
  };
  return (
    <Window title={`Proposal review · ${p?.path ?? s.branch}`} className="agent proposal">
      {!p ? (
        <p>The agent has not written a proposal in specs/&lt;change&gt;/proposal.md yet.</p>
      ) : (
        <>
          <p className="label">
            Status: <span className="badge">{p.status}</span>
            {proposals.length > 1 && ` (and ${proposals.length - 1} more)`}
          </p>
          <Markdown text={p.text} />
          <div className="agent__controls">
            <label className="label" htmlFor="decision-note">
              Note
            </label>
            <input id="decision-note" className="field" value={note} onChange={(e) => setNote(e.target.value)} />
            <button className="button" type="button" onClick={() => decide("approved")} disabled={busy || p.status === "approved"}>
              Approve
            </button>
            <button className="button" type="button" onClick={() => decide("rejected")} disabled={busy || p.status === "rejected"}>
              Reject
            </button>
          </div>
        </>
      )}
    </Window>
  );
}

export function AutonomyWindow(props: { factory?: FactoryView }) {
  const map = props.factory?.autonomy;
  return (
    <Window title="Autonomy map" className="agent">
      {!map ? (
        <p>No factory/autonomy.yaml in this repo.</p>
      ) : (
        <div className="document">
          <p className="label">Default level {map.default_level}. Levels: 0 autocomplete, 1 intern, 2 junior, 3 developer, 4 team, 5 dark factory.</p>
          <table className="grid">
            <thead>
              <tr>
                <th>Zone</th>
                <th>Paths</th>
                <th>Level</th>
                <th>Owner</th>
                <th>Gates</th>
              </tr>
            </thead>
            <tbody>
              {map.zones.map((z) => (
                <tr key={z.name}>
                  <td>{z.name}{z.legacy ? " (legacy)" : ""}</td>
                  <td>{z.paths.join(", ")}</td>
                  <td>
                    <span className="meter" aria-label={`level ${z.level} of 5`}>
                      {"■".repeat(z.level)}{"□".repeat(5 - z.level)}
                    </span>
                  </td>
                  <td>{z.owner}</td>
                  <td>{z.gates.join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Window>
  );
}

export function IntegrationsWindow(props: { factory?: FactoryView }) {
  const connectors = props.factory?.connectors ?? [];
  return (
    <Window title="Integrations" className="agent">
      <div className="document">
        {connectors.length === 0 && <p>No connector modules in integrations/.</p>}
        {connectors.map((c) => (
          <section key={c.name} className="connector">
            <h3>
              {c.name} <span className="badge">{c.environment}</span> {c.added ? <span className="ok">added</span> : <span className="warn">not added</span>}
            </h3>
            <p className="label">
              {c.description} · {c.server.package}@{c.server.version} · owner {c.owner}
            </p>
            <table className="grid">
              <tbody>
                {(["read", "write", "irreversible", "deny"] as const).map((k) => (
                  <tr key={k}>
                    <th>{k === "read" ? "allowed" : k === "write" ? "asks" : k === "irreversible" ? "always asks" : "denied"}</th>
                    <td>{c.tools[k]?.join(", ") || "none"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
        <p className="label">Add a connector with: npm run factory -- integrations add &lt;name&gt;</p>
      </div>
    </Window>
  );
}
