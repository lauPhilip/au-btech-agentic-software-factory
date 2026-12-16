// The loading animation: the 3-block ticker shown wherever the Wizard waits, in place of text like "Loading…" (specs/loader/proposal.md).
// It is the same ticker a working thread shows; styles/_motion.scss lights the blocks in turn and stops them when motion is off or reduced; _loader.scss lays out the line.
// The words stay as hidden text, so screen readers still say what is loading. loader() is a status that fits in a line of text; busy() goes
// inside a button, with aria-busy on the button. note() keeps a visible line next to the ticker, for waits where the words say more than "loading".
import { html, type TemplateResult } from "lit";

export function ticker(quiet = false): TemplateResult {
  return html`<span class="tick ${quiet ? "tick--quiet" : ""}" aria-hidden="true"><b></b><b></b><b></b></span>`;
}

export function loader(label: string): TemplateResult {
  return html`<span class="loader" role="status">${ticker()}<span class="sr-only">${label}</span></span>`;
}

export function busy(label: string): TemplateResult {
  return html`${ticker()}<span class="sr-only">${label}</span>`;
}

export function note(text: string): TemplateResult {
  return html`<span class="loader" role="status">${ticker()}<span>${text}</span></span>`;
}
