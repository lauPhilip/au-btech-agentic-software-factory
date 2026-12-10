// Connector store in the Wizard: every connector module in integrations/ as a card, with search and a Draft or Reviewed filter.
// Opening a card shows what each of its tools may do. Connectors are our own code; nothing here fetches from outside.
import { html, nothing, type TemplateResult } from "lit";
import type { Connector, FactoryView } from "./types.ts";

const icons = new URL("../../brand/icons.svg", import.meta.url).href;

export const SHELVES = ["All", "Draft", "Reviewed"] as const;
export type Shelf = (typeof SHELVES)[number];

export interface StoreState {
  query: string;
  shelf: Shelf;
  open?: string;
}

const CLASS = { read: "allowed", write: "asks", irreversible: "always asks", deny: "denied" } as const;

export function filterConnectors(list: Connector[], query: string, shelf: Shelf): Connector[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return list
    .filter((c) => shelf === "All" || c.status === shelf.toLowerCase())
    .filter((c) => words.every((w) => `${c.name} ${c.description} ${c.owner} ${(c.hosts ?? []).join(" ")}`.toLowerCase().includes(w)));
}

export function counts(c: Connector): string {
  return (["read", "write", "irreversible"] as const).map((k) => `${c.tools[k]?.length ?? 0} ${k}`).join(" · ");
}

function card(c: Connector, open: boolean, toggle: (name: string) => void): TemplateResult {
  return html`<li class="store__card ${open ? "store__card--open" : ""}">
    <button type="button" class="store__head" aria-expanded=${open} @click=${() => toggle(c.name)}>
      <svg class="store__icon" width="30" height="30" aria-hidden="true"><use href="${icons}#fds-plug"></use></svg>
      <span class="store__name">${c.name}</span>
      <span class="badge ${c.status === "draft" ? "badge--draft" : ""}">${c.status}</span>
    </button>
    <p class="label">${c.description}</p>
    <p class="store__meta">${counts(c)}</p>
    ${open
      ? html`<div class="store__details">
          <p>Owner ${c.owner}. Runs against: ${c.environment}. Calls: ${c.hosts?.join(", ") || "no hosts"}.</p>
          ${c.status === "draft" ? html`<p class="warn">Draft: not reviewed yet. Use it in the sandbox only.</p>` : nothing}
          <table class="grid"><tbody>${(Object.keys(CLASS) as (keyof typeof CLASS)[]).map((k) => html`<tr><th>${CLASS[k]}</th><td>${c.tools[k]?.join(", ") || "none"}</td></tr>`)}</tbody></table>
        </div>`
      : nothing}
  </li>`;
}

export function storeView(factory: FactoryView | undefined, state: StoreState, change: (next: StoreState) => void): TemplateResult {
  const list = filterConnectors(factory?.connectors ?? [], state.query, state.shelf);
  const toggle = (name: string) => change({ ...state, open: state.open === name ? undefined : name });
  return html`<div class="document store">
    <div class="store__bar">
      <input class="field" type="search" placeholder="Search connectors" aria-label="Search connectors" .value=${state.query}
        @input=${(e: Event) => change({ ...state, query: (e.target as HTMLInputElement).value })} />
      <div class="store__shelves" role="group" aria-label="Show">
        ${SHELVES.map((s) => html`<button type="button" class="button" aria-pressed=${state.shelf === s} @click=${() => change({ ...state, shelf: s })}>${s}</button>`)}
      </div>
    </div>
    ${list.length === 0 ? html`<p>No connectors match. Add one as a folder in integrations/.</p>` : nothing}
    <ul class="store__grid" aria-label="Connectors">${list.map((c) => card(c, state.open === c.name, toggle))}</ul>
  </div>`;
}
