// Numbers tab: the factory measures from the local event log and git, the same as `npm run factory -- metrics`, plus cost per zone.
// Measures that need GitHub say so instead of showing a number. Autonomy advice per zone shows whether a manual zone may switch to auto, or an auto zone should go back.
// Repeated mistakes show as lessons, each with a suggested rule, skill or test. Replay runs and their button come last (replay.ts).
import { html, type TemplateResult } from "lit";
import { replayView } from "./replay.ts";
import { loader } from "./loader.ts";
import type { DeskEvent, MetricsView, ReplayState } from "./types.ts";

export function numbersView(
  m: MetricsView | undefined,
  refresh: () => void,
  replay?: ReplayState,
  send: (e: DeskEvent) => void = () => undefined,
): TemplateResult {
  if (!m) return html`<p>${loader("Reading the event log")}</p>`;
  return html`<div class="document">
    <p>From ${m.threads} threads in this repo's local event log and its git history. Nothing is sent anywhere.</p>
    <table aria-label="Numbers">
      <tbody>${m.measures.map((x) => html`<tr><th scope="row">${x.name}</th><td><b>${x.value}</b></td><td>${x.detail}</td></tr>`)}</tbody>
    </table>
    ${
      m.zones.length > 0
        ? html`<h3>Cost per zone</h3>
          <table aria-label="Cost per zone">
            <thead><tr><th>Zone</th><th>Threads</th><th>Tokens</th><th>Agent time</th></tr></thead>
            <tbody>${m.zones.map((z) => html`<tr><td>${z.zone}</td><td>${z.threads}</td><td>${z.tokens}</td><td>${z.minutes} min</td></tr>`)}</tbody>
          </table>`
        : ""
    }
    ${
      (m.advice ?? []).length > 0
        ? html`<h3>Autonomy advice</h3>
          <p>From decision ADR-0005: a manual zone may switch to auto after 20 merged agent PRs with 90% approval and no revert. A revert sends an auto zone back to manual. This only advises; record a decision to change a mode.</p>
          <table aria-label="Autonomy advice">
            <thead><tr><th>Zone</th><th>Mode</th><th>Advice</th><th>Agent PRs</th><th>Reverted</th><th>Approval</th><th>Why</th></tr></thead>
            <tbody>${m.advice!.map((a) => html`<tr><td>${a.zone}</td><td>${a.mode}</td><td><b class=${a.advice === "back to manual" ? "error" : a.advice === "switch to auto" ? "ok" : ""}>${a.advice}</b></td><td>${a.merged}</td><td>${a.reverted}</td><td>${a.approval}</td><td>${a.reason}</td></tr>`)}</tbody>
          </table>`
        : ""
    }
    ${
      m.lessons && m.lessons.length > 0
        ? html`<h3>Repeated mistakes</h3>
          <ul aria-label="Lessons">${m.lessons.map((l) => html`<li><b>${l.what}</b> in ${l.threads.length} threads: ${l.detail}<br />${l.suggestion}</li>`)}</ul>`
        : ""
    }
    <button class="button" type="button" @click=${refresh}>Refresh</button>
    ${replayView(replay, send)}
  </div>`;
}
