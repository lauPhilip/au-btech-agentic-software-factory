// Projects column: the projects found in the repo, with their agent (one dropdown and its setup), repos and thread settings, and Project and
// Night (the night shift's morning report) tabs. Rules, Store, Numbers and Deliver are pages on the Desktop. Picking one sets the project the lead works on.
// The Project tab shows the same details as the Project page (project.ts). The column can be collapsed to a thin strip; the choice is kept in local storage.
// New project opens a short form that writes factory/projects/<name>/. Tab rows move with the arrow keys.
import { html, type TemplateResult } from "lit";
import { Light, store, win } from "./app.ts";
import "./project.ts";
import { morningView } from "./morning.ts";
import { onTabKey } from "./tabs.ts";

const VIEWS = ["Project", "Night"] as const;
const KEY = "wizard.projects.collapsed";

export class ProjectList extends Light {
  private view: (typeof VIEWS)[number] = "Project";
  private collapsed = globalThis.localStorage?.getItem(KEY) === "1";
  private adding = false;
  private draft = { name: "", description: "", github: "" };

  newProject(): TemplateResult {
    if (!this.adding) return html`<button class="button" type="button" @click=${() => ((this.adding = true), this.requestUpdate())}>New project</button>`;
    const field = (key: keyof typeof this.draft, label: string, hint: string) => html`<label class="form__row">${label}
      <input class="field" aria-label=${label} placeholder=${hint} .value=${this.draft[key]} @input=${(e: Event) => (this.draft[key] = (e.target as HTMLInputElement).value)} /></label>`;
    const create = () => {
      store.send({ type: "project.create", data: { ...this.draft, name: this.draft.name.trim().toLowerCase() } });
      this.adding = false;
      this.draft = { name: "", description: "", github: "" };
      this.requestUpdate();
    };
    return html`<form class="form" aria-label="New project" @submit=${(e: Event) => (e.preventDefault(), create())}>
      ${field("name", "Project name", "invoices")}
      ${field("description", "What it is for", "Invoice app for the finance team")}
      ${field("github", "GitHub repo", "owner/name")}
      <div class="entry__actions"><button class="button" type="submit">Create</button>
        <button class="button" type="button" @click=${() => ((this.adding = false), this.requestUpdate())}>Cancel</button></div>
    </form>`;
  }

  toggle(): void {
    this.collapsed = !this.collapsed;
    globalThis.localStorage?.setItem(KEY, this.collapsed ? "1" : "0");
    this.requestUpdate();
  }

  show(view: (typeof VIEWS)[number]): void {
    this.view = view;
    if (view === "Night") store.send({ type: "morning.get" });
    this.requestUpdate();
  }

  render(): TemplateResult {
    this.classList.toggle("projects--collapsed", this.collapsed);
    const label = this.collapsed ? "Show projects" : "Hide projects";
    const tools = html`<button type="button" class="button" title=${label} aria-label=${label} aria-expanded=${!this.collapsed} @click=${() => this.toggle()}>${this.collapsed ? "»" : "«"}</button>`;
    if (this.collapsed) return win("Projects", [], "window--strip", true, tools);
    const { projects, project } = store.state;
    const pick = (name: string) => store.apply({ type: "project", data: { name } });
    return win("Projects", html`
      <ul class="list projects__list" aria-label="Projects">
        ${projects.length === 0 ? html`<li>No projects yet. Make one to start.</li>` : ""}
        ${projects.map((p) => html`<li><button type="button" aria-current=${p.name === project} @click=${() => pick(p.name)}>${p.name}</button></li>`)}
      </ul>
      ${this.newProject()}
      <div class="tabs" role="tablist" @keydown=${onTabKey}>
        ${VIEWS.map((v) => html`<button type="button" role="tab" class="tabs__tab" aria-selected=${this.view === v} tabindex=${this.view === v ? 0 : -1} @click=${() => this.show(v)}>${v}</button>`)}
      </div>
      ${this.view === "Night" ? morningView(store.state.morning, () => store.send({ type: "morning.get" })) : ""}
      ${this.view === "Project" ? html`<wizard-project></wizard-project>` : ""}`, "", true, tools);
  }
}

customElements.define("wizard-projects", ProjectList);
