// The window's Minimize, Maximize and Close buttons at the right end of the header, drawn as raised putty buttons with the brand's
// pixel icons so they match the rest of the app. macOS keeps its own traffic lights, so there it shows none. See wizard/frame.ts.
import { html, nothing, type TemplateResult } from "lit";
import { icon } from "./desktop.ts";

const CAPTION = [
  { type: "window.minimize", name: "Minimize", icon: "min" },
  { type: "window.maximize", name: "Maximize", icon: "max" },
  { type: "window.exit", name: "Close", icon: "x" },
] as const;

export function captionButtons(mac: boolean, send: (event: { type: string }) => void): TemplateResult | typeof nothing {
  if (mac) return nothing;
  return html`<nav class="caption" aria-label="Window">
    ${CAPTION.map(
      (b) => html`<button type="button" class="caption__button" title=${b.name} aria-label=${b.name}
      @click=${() => send({ type: b.type })}>${icon(b.icon, 16)}</button>`,
    )}
  </nav>`;
}
