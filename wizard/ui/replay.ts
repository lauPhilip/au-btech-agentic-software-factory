// Replay in the Numbers tab: the saved replay runs from .factory/replay/, newest first, with the agent, model and how many changes it
// solved, and a button that replays the last 10 merged changes with the default agent (wizard/server/replay.ts). One run at a time.
import { html, nothing, type TemplateResult } from "lit";
import type { DeskEvent, ReplayState } from "./types.ts";
import { busy } from "./loader.ts";

export function reduceReplay(state: ReplayState | undefined, event: DeskEvent): ReplayState {
  const now = state ?? { runs: [] };
  const data = (event.data ?? {}) as Partial<ReplayState> & { text?: string };
  if (event.type === "replay.runs") return { ...now, runs: data.runs ?? [], running: data.running === true };
  if (event.type === "replay.started") return { ...now, running: true, text: undefined };
  return { ...now, runs: data.runs ?? now.runs, running: false, text: data.text };
}

export function replayView(replay: ReplayState | undefined, send: (e: DeskEvent) => void): TemplateResult {
  const runs = replay?.runs ?? [];
  return html`<h3>Replay</h3>
    <p>Replays your own merged changes with an agent. The changes' own tests judge the result. Use it before you change the default agent or model.</p>
    ${
      runs.length === 0
        ? html`<p>No replay runs yet.</p>`
        : html`<table aria-label="Replay runs">
          <thead><tr><th>When</th><th>Agent</th><th>Solved</th><th>Median minutes</th></tr></thead>
          <tbody>${runs.map((r) => html`<tr><td>${r.at.slice(0, 16).replace("T", " ")}</td><td>${r.agent}${r.model ? ` (${r.model})` : ""}</td><td>${r.solved} of ${r.changes.length}</td><td>${median(r.changes.map((c) => c.minutes))}</td></tr>`)}</tbody>
        </table>`
    }
    ${replay?.text ? html`<pre class="label">${replay.text}</pre>` : nothing}
    <button class="button" type="button" ?disabled=${replay?.running} aria-busy=${replay?.running ? "true" : "false"} @click=${() => send({ type: "replay.run", data: { count: 10 } })}>${replay?.running ? busy("Replaying") : "Replay 10 changes"}</button>`;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}
