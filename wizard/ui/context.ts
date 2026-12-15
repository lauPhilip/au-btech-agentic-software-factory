// The Context box on the Project page: what the lead gets at every start (brief, notes, context files, my notes), each with its size,
// a 12-cell meter against the 24 KB cap, and what the context check says. Pick an item to read it. Threads get only what the lead picks.
import { html, type TemplateResult } from "lit";
import type { ContextView } from "./types.ts";

const CELLS = 12;
const KIND = { brief: "Brief", note: "Note", file: "Context file", mine: "My note" } as const;

export const kb = (bytes: number): string => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`);

function meter(view: ContextView): TemplateResult {
  const used = Math.min(CELLS, Math.ceil((view.total / view.cap) * CELLS));
  const over = view.total > view.cap;
  const label = `Context: ${kb(view.total)} of ${kb(view.cap)}`;
  return html`<span class="meter ${over ? "meter--hit" : used >= CELLS * 0.75 ? "meter--warn" : ""}" role="img" aria-label=${label} title=${label}>
    ${Array.from({ length: CELLS }, (_, i) => html`<b class=${i < used ? "on" : ""}></b>`)}</span>`;
}

export function contextBox(view: ContextView | undefined, open: string | undefined, pick: (name: string) => void): TemplateResult {
  if (!view) return html`<h3>Context</h3><p role="status">Reading the project context…</p>`;
  const shown = view.items.find((i) => i.name === open);
  return html`<h3>Context</h3>
    <p>The lead reads this at every start and restart. Threads get only what the lead picks for them.</p>
    <p>${meter(view)} ${kb(view.total)} of ${kb(view.cap)}${view.review_by ? html` · Review by ${view.review_by}` : ""}</p>
    ${view.problems.length > 0 ? html`<ul class="readiness" aria-label="Context problems">${view.problems.map((p) => html`<li class="readiness__block"><b>✗</b> ${p}</li>`)}</ul>` : ""}
    <ul class="repos" aria-label="Context items">
      ${view.items.map(
        (i) => html`<li>
          <button class="button" type="button" aria-pressed=${i.name === open} @click=${() => pick(i.name)}>${i.name}</button>
          <span class="repos__about">${KIND[i.kind]} · ${kb(i.size)}${i.kind === "mine" ? " · only on this PC" : ""}</span>
        </li>`,
      )}
    </ul>
    ${view.items.length === 0 ? html`<p>No context yet.</p>` : ""}
    ${shown ? html`<pre class="code" aria-label="Text of ${shown.name}"><code>${shown.text}</code></pre>` : ""}`;
}
