// About window: the Wizard's version, licence and where it was made, links to the docs and to report a bug, and a short note on the research event log.
// Links open in the system browser (see wizard/links.ts). The window closes with its Close button or the Escape key, and Tab stays inside it.
// helpBody shows the same on the Help page, with the keys that move between pages. Both show the update line from update.ts when given.
import { html, nothing, type TemplateResult } from "lit";
import pkg from "../../package.json" with { type: "json" };

const REPO = "https://github.com/lauPhilip/au-btech-agentic-software-factory";

export interface About {
  version: string;
  licence: string;
  links: { label: string; href: string }[];
  research: string;
  made: string;
}

export function about(): About {
  return {
    version: pkg.version,
    licence: pkg.license,
    made: "Department of Business Development and Technology, Aarhus University",
    links: [
      { label: "Read the docs", href: `${REPO}/blob/main/docs/wizard.md` },
      { label: "Report a bug", href: `${REPO}/issues/new` },
      { label: "What changed", href: `${REPO}/blob/main/CHANGELOG.md` },
    ],
    research: "The Wizard keeps a log of what agents and people do, on this computer only. It is shared for research only if you turn on research mode and agree.",
  };
}

export function helpBody(keys: TemplateResult, update: TemplateResult | typeof nothing = nothing): TemplateResult {
  const info = about();
  return html`<div class="document">
    <p><strong>Factory Wizard ${info.version}</strong>. Licence: ${info.licence}. Made at the ${info.made}.</p>
    ${update}
    <ul class="about__links">${info.links.map((link) => html`<li><a href=${link.href} target="_blank" rel="noreferrer">${link.label}</a></li>`)}</ul>
    <h3>Keys</h3>
    ${keys}
    <p class="about__note">${info.research}</p>
  </div>`;
}

export function wrapTab(index: number, count: number, back: boolean): number | undefined {
  if (count === 0) return undefined;
  if (back) return index <= 0 ? count - 1 : undefined;
  return index < 0 || index >= count - 1 ? 0 : undefined;
}

function keepTab(event: KeyboardEvent): void {
  const items = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("a[href], button")];
  const next = wrapTab(items.indexOf(document.activeElement as HTMLElement), items.length, event.shiftKey);
  if (next === undefined) return;
  event.preventDefault();
  items[next].focus();
}

export function aboutWindow(close: () => unknown, update: TemplateResult | typeof nothing = nothing): TemplateResult {
  const info = about();
  return html`<div class="about" role="dialog" aria-modal="true" aria-label="About Factory Wizard"
    @keydown=${(event: KeyboardEvent) => (event.key === "Escape" ? close() : event.key === "Tab" && keepTab(event))}>
    <section class="window">
      <header class="window__title"><h2>About Factory Wizard</h2></header>
      <div class="window__body">
        <p><strong>Factory Wizard ${info.version}</strong></p>
        ${update}
        <p>Licence: ${info.licence}. Made at the ${info.made}.</p>
        <ul class="about__links">${info.links.map((link) => html`<li><a href=${link.href} target="_blank" rel="noreferrer">${link.label}</a></li>`)}</ul>
        <p class="about__note">${info.research}</p>
        <button class="button" type="button" @click=${close}>Close</button>
      </div>
    </section>
  </div>`;
}
