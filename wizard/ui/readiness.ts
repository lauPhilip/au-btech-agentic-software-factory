// Readiness box on the Project page: what `factory readiness` lists for this repo, each line ok, warning or blocking with its fix.
// Check readiness only looks; Try each check also runs every check once, which can take minutes, so the box says it is running, with the loading ticker.
import { html, type TemplateResult } from "lit";
import type { ReadinessItemView } from "./types.ts";
import { note } from "./loader.ts";

const MARK = { ok: "✓", warn: "!", block: "✗" } as const;

export function readinessBox(items: ReadinessItemView[] | undefined, check: (run: boolean) => void, running = false): TemplateResult {
  const blocks = (items ?? []).filter((i) => i.level === "block").length;
  const tried = (items ?? []).some((i) => /passes on this commit|fails before any agent change/.test(i.detail));
  return html`<h3>Ready for agents?</h3>
    ${
      items === undefined
        ? html`<p>Check what in this repo would block an agent, such as no test command or a tool missing from this computer.</p>`
        : html`<ul class="readiness" aria-label="Readiness">
          ${items.map((i) => html`<li class=${`readiness__${i.level}`}><b>${MARK[i.level]} ${i.name}</b>: ${i.detail}${i.fix ? html`<br />Fix: ${i.fix}` : ""}</li>`)}
        </ul>
        <p><b>${blocks === 0 ? "Ready for agents." : `${blocks} thing(s) block agents.`}</b>${tried ? "" : " Press Try each check to also run each check once."}</p>`
    }
    ${running ? html`<p>${note("Trying each check. This can take a few minutes.")}</p>` : ""}
    <div class="entry__actions">
      <button class="button" type="button" ?disabled=${running} @click=${() => check(false)}>Check readiness</button>
      <button class="button" type="button" ?disabled=${running} @click=${() => check(true)}>Try each check</button>
    </div>`;
}
