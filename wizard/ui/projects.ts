// Projects column: the projects found in the repo, with their agent (one dropdown and its setup), repos and thread settings, and tabs for
// rules, the connector store, the factory's numbers, the night shift's morning report and Deliver. Picking one sets the project the lead works on. The Project tab also checks the repo is ready for agents.
// The column can be collapsed to a thin strip; the choice is kept in local storage. New project opens a short form that writes factory/projects/<name>/. Tab rows move with the arrow keys.
// Each repo other than the main one can be linked to a folder on this machine, cloned with gh, or unlinked.
import { html, type TemplateResult } from "lit";
import { Light, store, win } from "./app.ts";
import { autonomy } from "./factory.ts";
import { agentBox } from "./agents.ts";
import { storeView, type StoreState } from "./store.ts";
import { deliverTab } from "./deliver.ts";
import { numbersView } from "./numbers.ts";
import { morningView } from "./morning.ts";
import { readinessBox } from "./readiness.ts";
import { onTabKey } from "./tabs.ts";

const VIEWS = ["Project", "Rules", "Store", "Numbers", "Night", "Deliver"] as const;
const KEY = "wizard.projects.collapsed";

export class ProjectList extends Light {
  private view: (typeof VIEWS)[number] = "Project";
  private collapsed = globalThis.localStorage?.getItem(KEY) === "1";
  private shop: StoreState = { query: "", shelf: "All" };
  private adding = false;
  private draft = { name: "", description: "", github: "" };

  repoActions(project: string, github: string, state: string): TemplateResult {
    const send = (type: string) => store.send({ type, data: { project, github } });
    const button = (label: string, type: string) => html`<button class="button" type="button" aria-label="${label} ${github}" @click=${() => send(type)}>${label}</button>`;
    return html`<div class="entry__actions">${state === "not linked" ? [button("Link folder", "repo.link"), button("Clone", "repo.clone")] : button("Unlink", "repo.unlink")}</div>`;
  }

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
    if (view === "Deliver") store.send({ type: "deliver.get" });
    if (view === "Numbers") store.send({ type: "metrics.get" });
    if (view === "Night") store.send({ type: "morning.get" });
    this.requestUpdate();
  }

  render(): TemplateResult {
    this.classList.toggle("projects--collapsed", this.collapsed);
    const label = this.collapsed ? "Show projects" : "Hide projects";
    const tools = html`<button type="button" class="button" title=${label} aria-label=${label} aria-expanded=${!this.collapsed} @click=${() => this.toggle()}>${this.collapsed ? "»" : "«"}</button>`;
    if (this.collapsed) return win("Projects", [], "window--strip", true, tools);
    const { projects, project } = store.state;
    const current = projects.find((p) => p.name === project);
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
      ${this.view === "Rules" ? autonomy(store.state.factory) : ""}
      ${this.view === "Numbers" ? numbersView(store.state.metrics, () => store.send({ type: "metrics.get" })) : ""}
      ${this.view === "Night" ? morningView(store.state.morning, () => store.send({ type: "morning.get" })) : ""}
      ${this.view === "Store"
        ? storeView(store.state.factory, this.shop, (next) => ((this.shop = next), this.requestUpdate()), current, (connector, on) =>
            store.send({ type: "project.connector", data: { name: current?.name, connector, on } }))
        : ""}
      ${this.view === "Deliver" ? deliverTab(store.state.deliver, (e) => store.send(e)) : ""}
      ${this.view === "Project" && current
        ? html`<div class="document">
            <p>${current.description}</p>
            <h3>Repos</h3>
            <ul class="repos">${current.repos.map((r) => html`<li>
              <b>${r.github}</b>${r.main ? " (main)" : ""}${r.state ? html` <span class="repos__state repos__state--${r.state.replace(" ", "-")}">${r.state}</span>` : ""}
              ${r.about ? html`<br><span class="repos__about">${r.about}</span>` : ""}
              ${r.state === "read only" ? html`<br><span class="repos__about">No factory/ folder, so the lead can read it but threads cannot start there.</span>` : ""}
              ${r.main || !r.state ? "" : this.repoActions(current.name, r.github, r.state)}
            </li>`)}</ul>
            <h3>Agent</h3>
            ${agentBox(current, store.state)}
            ${current.model ? html`<p>Model: <b>${current.model}</b>, fixed by this project. It wins over the model picked under the agent.</p>` : ""}
            <h3>Threads</h3>
            <p>New threads: ${current.threads.approval === "ask" ? "ask me first" : "lead decides"}.
              Run: ${current.threads.workspace}. Max open: ${current.threads.max_parallel ?? "no limit"}.</p>
            ${readinessBox(store.state.readiness, () => store.send({ type: "readiness.get" }))}
          </div>`
        : ""}`, "", true, tools);
  }
}

customElements.define("wizard-projects", ProjectList);
