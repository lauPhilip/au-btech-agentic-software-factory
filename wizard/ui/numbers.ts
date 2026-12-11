// Numbers tab: the factory measures from the local event log and git, the same as `npm run factory -- metrics`, plus cost per zone.
// Measures that need GitHub say so instead of showing a number. Repeated mistakes show as lessons, each with a suggested rule, skill or test.
import { html, type TemplateResult } from "lit";
import type { MetricsView } from "./types.ts";

export function numbersView(m: MetricsView | undefined, refresh: () => void): TemplateResult {
  if (!m) return html`<p>Reading the event log…</p>`;
  return html`<div class="document">
    <p>From ${m.threads} threads in this repo's local event log and its git history. Nothing is sent anywhere.</p>
    <table aria-label="Numbers">
      <tbody>${m.measures.map((x) => html`<tr><th scope="row">${x.name}</th><td><b>${x.value}</b></td><td>${x.detail}</td></tr>`)}</tbody>
    </table>
    ${m.zones.length > 0
      ? html`<h3>Cost per zone</h3>
          <table aria-label="Cost per zone">
            <thead><tr><th>Zone</th><th>Threads</th><th>Tokens</th><th>Agent time</th></tr></thead>
            <tbody>${m.zones.map((z) => html`<tr><td>${z.zone}</td><td>${z.threads}</td><td>${z.tokens}</td><td>${z.minutes} min</td></tr>`)}</tbody>
          </table>`
      : ""}
    ${m.lessons && m.lessons.length > 0
      ? html`<h3>Repeated mistakes</h3>
          <ul aria-label="Lessons">${m.lessons.map((l) => html`<li><b>${l.what}</b> in ${l.threads.length} threads: ${l.detail}<br />${l.suggestion}</li>`)}</ul>`
      : ""}
    <button class="button" type="button" @click=${refresh}>Refresh</button>
  </div>`;
}
