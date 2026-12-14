// Bomb box: a classic error window with a pixel bomb, for a thread that stopped for good (its repair loop gave up, or its agent crashed).
// Not for a budget pause or small errors, and not while that thread is open on the Workbench, where its own line already says why. It says what failed and offers Open thread and OK, shows once per failure, and never takes focus. Its title bar is a div, so the app bar stays the only banner landmark.
// It shakes 3 times and the fuse sparks; both stop when motion is off or reduced (styles/_bomb.scss).
import { html, svg, type TemplateResult } from "lit";
import { blockedReason, BUDGET_GAP } from "./blocked.ts";
import type { State } from "./types.ts";

export interface Bomb {
  id: string;
  title: string;
  reason: string;
  key: string;
}

const PIXELS = ["....##", "...#..", ".####.", "######", "##.###", "######", "######", ".####."];

export function bombFor(state: Pick<State, "threads">, seen: ReadonlySet<string>, open?: string): Bomb | undefined {
  for (const c of Object.values(state.threads)) {
    if (c.id === open || c.state !== "blocked" || (!c.gap && !c.error) || c.gap?.startsWith(BUDGET_GAP)) continue;
    const reason = blockedReason(c) ?? "";
    const key = `${c.id}:${reason}`;
    if (!seen.has(key)) return { id: c.id, title: c.title || c.branch || c.id, reason, key };
  }
  return undefined;
}

function icon(): TemplateResult {
  const cells = PIXELS.flatMap((row, y) => [...row].map((c, x) => (c === "#" ? svg`<rect x=${x} y=${y} width="1" height="1" />` : null)));
  return html`<svg class="bomb__icon" width="48" height="64" viewBox="0 0 6 8" shape-rendering="crispEdges" aria-hidden="true">${cells}<rect class="bomb__spark" x="4" y="0" width="2" height="1" /></svg>`;
}

export function bombBox(b: Bomb, open: () => void, ok: () => void): TemplateResult {
  return html`<section class="bomb window" role="alert" aria-label="Thread stopped">
    <div class="window__title bomb__title"><h2>Thread stopped</h2></div>
    <div class="bomb__body">${icon()}<p><b>${b.title}</b> stopped. ${b.reason}<br />Open the thread to see what failed.</p></div>
    <div class="bomb__buttons">
      <button type="button" class="button" @click=${open}>Open thread</button>
      <button type="button" class="button" @click=${ok}>OK</button>
    </div>
  </section>`;
}
