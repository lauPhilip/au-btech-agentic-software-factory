// Connector store in the Wizard: every connector module in integrations/ as a card, with search and Draft, Reviewed or Added filters.
// Opening a card shows what each of its tools may do, and adds it to or removes it from the current project. Drafts carry a warning. Connectors are our own code; nothing here fetches from outside.
// When the project's connectors form the lethal trio (src/trio.ts) and project.yaml has no allow_trio, the Store warns that threads will not start.
// A connector with settings or keys gets a Connect form: settings are shown as saved, keys only as "saved", never their value. Saving sends
// connector.save; the Wizard keeps keys encrypted on this PC (wizard/server/keys.ts). Test connection sends connector.test, which runs the
// connector's check tool, and shows what came back. A connector with signin gets a Sign in button: connector.signin opens the browser
// (wizard/server/connector-signin.ts) and the answer shows in the same line.
import { html, nothing, type TemplateResult } from "lit";
import { lethalTrio, trioText } from "../../src/trio.ts";
import type { ConnectField, Connector, ConnectorKeys, FactoryView, ProjectView } from "./types.ts";

const icons = new URL("../../brand/icons.svg", import.meta.url).href;

const SHELVES = ["All", "Draft", "Reviewed", "Added"] as const;
export type Shelf = (typeof SHELVES)[number];

export interface StoreState {
  query: string;
  shelf: Shelf;
  open?: string;
}

const CLASS = { read: "allowed", write: "asks", irreversible: "always asks", deny: "denied" } as const;

type Toggle = (connector: string, on: boolean) => void;

export interface Connect {
  saved?: ConnectorKeys;
  save: (connector: string, settings: Record<string, string>, keys: Record<string, string>) => void;
  test?: (connector: string) => void;
  signin?: (connector: string) => void;
  tested?: { connector: string; ok: boolean; text: string };
}

function formValues(form: HTMLFormElement, names: string[]): Record<string, string> {
  return Object.fromEntries(names.map((n) => [n, (form.elements.namedItem(n) as HTMLInputElement | null)?.value ?? ""]));
}

function field(c: Connector, name: string, f: ConnectField, value: string, secret: boolean, saved: boolean): TemplateResult {
  const hint = secret ? (saved ? "saved; type a new one to replace it" : "not saved yet") : (f.default ?? "");
  return html`<label class="store__field">${f.label}
    <input class="field" name=${name} id=${`${c.name}-${name}`} type=${secret ? "password" : "text"} autocomplete="off" .value=${secret ? "" : value} placeholder=${hint} />
    ${secret && saved ? html`<span class="label">Saved. Type a new one to replace it.</span>` : nothing}
    ${f.help ? html`<span class="label">${f.help}</span>` : nothing}</label>`;
}

function tested(c: Connector, connect: Connect): TemplateResult | typeof nothing {
  const t = connect.tested;
  if (t?.connector !== c.name) return nothing;
  return html`<span class=${t.ok ? "" : "warn"}>${t.ok ? "Connected" : "Not connected"}: ${t.text || "no answer"}</span>`;
}

function connectForm(c: Connector, connect: Connect): TemplateResult | typeof nothing {
  const settings = Object.entries(c.settings ?? {});
  const keys = Object.entries(c.keys ?? {});
  if (settings.length + keys.length === 0) return nothing;
  const saved = connect.saved?.[c.name];
  const submit = (e: Event) => {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    connect.save(
      c.name,
      formValues(
        form,
        settings.map(([n]) => n),
      ),
      formValues(
        form,
        keys.map(([n]) => n),
      ),
    );
    for (const [n] of keys) (form.elements.namedItem(n) as HTMLInputElement).value = "";
  };
  const done = keys.length > 0 && keys.every(([n]) => saved?.keys.includes(n));
  return html`<form class="store__connect" aria-label=${`Connect ${c.name}`} @submit=${submit}>
    <h3>Connect</h3>
    <p class="label">Use a test or sandbox account. Keys stay on this PC, encrypted, and never go in the repo.</p>
    ${settings.map(([n, f]) => field(c, n, f, saved?.settings[n] ?? "", false, false))}
    ${keys.map(([n, f]) => field(c, n, f, "", true, saved?.keys.includes(n) ?? false))}
    <div>
      <button type="submit" class="button">Save</button>
      ${c.signin && connect.signin ? html`<button type="button" class="button" @click=${() => connect.signin!(c.name)}>Sign in with the browser</button>` : nothing}
      ${c.check && connect.test ? html`<button type="button" class="button" @click=${() => connect.test!(c.name)}>Test connection</button>` : nothing}
    </div>
    <span role="status">${done ? "Keys saved on this PC." : nothing} ${tested(c, connect)}</span>
  </form>`;
}

export function filterConnectors(list: Connector[], query: string, shelf: Shelf, added: string[] = []): Connector[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return list
    .filter((c) => shelf === "All" || (shelf === "Added" ? added.includes(c.name) : c.status === shelf.toLowerCase()))
    .filter((c) => words.every((w) => `${c.name} ${c.description} ${c.owner} ${(c.hosts ?? []).join(" ")}`.toLowerCase().includes(w)));
}

export function counts(c: Connector): string {
  return (["read", "write", "irreversible"] as const).map((k) => `${c.tools[k]?.length ?? 0} ${k}`).join(" · ");
}

function addButton(c: Connector, project: ProjectView | undefined, added: boolean, set: Toggle): TemplateResult {
  if (!project) return html`<p>Pick a project to add this connector to it.</p>`;
  const label = added ? `Remove from ${project.name}` : `Add to ${project.name}${c.status === "draft" ? " (draft)" : ""}`;
  return html`<button type="button" class="button" @click=${() => set(c.name, !added)}>${label}</button>`;
}

function card(c: Connector, open: boolean, toggle: (name: string) => void, project: ProjectView | undefined, set: Toggle, connect?: Connect): TemplateResult {
  const added = project?.connectors?.includes(c.name) ?? false;
  return html`<li class="store__card ${open ? "store__card--open" : ""}">
    <button type="button" class="store__head" aria-expanded=${open} @click=${() => toggle(c.name)}>
      <svg class="store__icon" width="30" height="30" aria-hidden="true"><use href="${icons}#fds-plug"></use></svg>
      <span class="store__name">${c.name}</span>
      <span class="badge ${c.status === "draft" ? "badge--draft" : ""}">${c.status}</span>
      ${added ? html`<span class="badge">added</span>` : nothing}
    </button>
    <p class="label">${c.description}</p>
    <p class="store__meta">${counts(c)}</p>
    ${
      open
        ? html`<div class="store__details">
          <p>Owner ${c.owner}. Runs against: ${c.environment}. Calls: ${c.hosts?.join(", ") || "no hosts"}.</p>
          ${c.status === "draft" ? html`<p class="warn">Draft: not reviewed yet. Use it in the sandbox only.</p>` : nothing}
          <table class="grid"><tbody>${(Object.keys(CLASS) as (keyof typeof CLASS)[]).map((k) => html`<tr><th>${CLASS[k]}</th><td>${c.tools[k]?.join(", ") || "none"}</td></tr>`)}</tbody></table>
          ${connect ? connectForm(c, connect) : nothing} ${addButton(c, project, added, set)}
        </div>`
        : nothing
    }
  </li>`;
}

export function storeView(
  factory: FactoryView | undefined,
  state: StoreState,
  change: (next: StoreState) => void,
  project?: ProjectView,
  set: Toggle = () => undefined,
  connect?: Connect,
): TemplateResult {
  const list = filterConnectors(factory?.connectors ?? [], state.query, state.shelf, project?.connectors);
  const toggle = (name: string) => change({ ...state, open: state.open === name ? undefined : name });
  const trio = project && !project.allow_trio ? lethalTrio((factory?.connectors ?? []).filter((c) => project.connectors?.includes(c.name))) : undefined;
  return html`<div class="document store">
    ${trio ? html`<p class="warn" role="alert">Lethal trio: this project ${trioText(trio)}. Threads will not start until allow_trio in project.yaml names a decision record that accepts this.</p>` : nothing}
    <div class="store__bar">
      <input class="field" type="search" placeholder="Search connectors" aria-label="Search connectors" .value=${state.query}
        @input=${(e: Event) => change({ ...state, query: (e.target as HTMLInputElement).value })} />
      <div class="store__shelves" role="group" aria-label="Show">
        ${SHELVES.map((s) => html`<button type="button" class="button" aria-pressed=${state.shelf === s} @click=${() => change({ ...state, shelf: s })}>${s}</button>`)}
      </div>
    </div>
    ${list.length === 0 ? html`<p>No connectors match. Add one as a folder in integrations/.</p>` : nothing}
    <ul class="store__grid" aria-label="Connectors">${list.map((c) => card(c, state.open === c.name, toggle, project, set, connect))}</ul>
  </div>`;
}
