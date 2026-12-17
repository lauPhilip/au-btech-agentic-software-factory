// Night tab: the morning report of the last night shift. Each night thread with its issue, state, checks, Verify verdict, cost and the
// questions it parked, then the ready issues it skipped and why. Pull requests stay a person's step: open the thread and use its button.
import { html, type TemplateResult } from "lit";
import type { MorningView } from "./types.ts";
import { loader } from "./loader.ts";

const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: "long", hour: "2-digit", minute: "2-digit" });

export function morningView(m: MorningView | null | undefined, refresh: () => void): TemplateResult {
  const button = html`<button class="button" type="button" @click=${refresh}>Refresh</button>`;
  if (m === undefined) return html`<p>${loader("Reading the event log")}</p>`;
  if (m === null)
    return html`<div class="document"><p>No night shift has run yet. Turn it on with <code>night_shift</code> in <code>factory/wizard.yaml</code>.</p>${button}</div>`;
  return html`<div class="document">
    <h3>Morning report</h3>
    <p>Night shift from ${when(m.at)}${m.finished ? "" : ", still running"}: ${m.threads.length} thread(s), ${m.skipped.length} issue(s) skipped.</p>
    <table class="grid" aria-label="Night threads">
      <thead><tr><th>Issue</th><th>State</th><th>Checks</th><th>Verify</th><th>Cost</th><th>Parked questions</th></tr></thead>
      <tbody>${m.threads.map(
        (t) => html`<tr><td>#${t.issue}</td><td>${t.state}</td>
        <td>${t.checks ? `${t.checks.ok ? "✓ pass" : "✗ fail"} at ${t.checks.commit.slice(0, 7)}` : "not run"}</td><td>${t.verdict ?? "not run"}</td>
        <td>${t.tokens} tokens, ${t.minutes} min</td><td>${t.parked.length === 0 ? "none" : t.parked.join("; ")}</td></tr>`,
      )}</tbody>
    </table>
    ${m.skipped.length > 0 ? html`<h3>Skipped</h3><ul aria-label="Skipped issues">${m.skipped.map((s) => html`<li>#${s.issue}: ${s.reason}</li>`)}</ul>` : ""}
    <p>Open a thread to review it. Opening the draft pull request is your step.</p>
    ${button}
  </div>`;
}
