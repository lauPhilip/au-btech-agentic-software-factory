// Numbers tab: the factory measures from the local event log and git, the same as `npm run factory -- metrics`, plus cost per zone.
// Measures that need GitHub say so instead of showing a number.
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
    <button class="button" type="button" @click=${refresh}>Refresh</button>
  </div>`;
}
