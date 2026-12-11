// Readiness box in the Project tab: what `factory readiness` lists for this repo, each line ok, warning or blocking with its fix.
// The Wizard only looks; running each check once is left to `factory readiness --run` in a terminal, since it can take minutes.
import { html, type TemplateResult } from "lit";
import type { ReadinessItemView } from "./types.ts";

const MARK = { ok: "✓", warn: "!", block: "✗" } as const;

export function readinessBox(items: ReadinessItemView[] | undefined, check: () => void): TemplateResult {
  const blocks = (items ?? []).filter((i) => i.level === "block").length;
  return html`<h3>Ready for agents?</h3>
    ${items === undefined
      ? html`<p>Check what in this repo would block an agent, such as no test command or a tool missing from this computer.</p>`
      : html`<ul class="readiness" aria-label="Readiness">
          ${items.map((i) => html`<li class=${`readiness__${i.level}`}><b>${MARK[i.level]} ${i.name}</b>: ${i.detail}${i.fix ? html`<br />Fix: ${i.fix}` : ""}</li>`)}
        </ul>
        <p><b>${blocks === 0 ? "Ready for agents." : `${blocks} thing(s) block agents.`}</b> Run <code>npm run factory -- readiness --run</code> to also try each check once.</p>`}
    <button class="button" type="button" @click=${check}>Check readiness</button>`;
}
