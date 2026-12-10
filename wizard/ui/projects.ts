// Projects column: the projects found in the repo, with their agent, repos and thread settings, and tabs for agents, rules, the
// connector store, the factory's numbers and Deliver. Picking one sets the project the lead works on.
// The column can be collapsed to a thin strip; the choice is kept in local storage. New project opens a short form that writes factory/projects/<name>/. Tab rows move with the arrow keys.
import { html, type TemplateResult } from "lit";
import { Light, store, win } from "./app.ts";
import { autonomy } from "./factory.ts";
import { agentsView, loadAgents } from "./agents.ts";
import { agentReady } from "./state.ts";
import { storeView, type StoreState } from "./store.ts";
import { deliverTab } from "./deliver.ts";
import { numbersView } from "./numbers.ts";
import { onTabKey } from "./tabs.ts";

const VIEWS = ["Project", "Agents", "Rules", "Store", "Numbers", "Deliver"] as const;
const KEY = "wizard.projects.collapsed";

export class ProjectList extends Light {
  private view: (typeof VIEWS)[number] = "Project";
  private collapsed = globalThis.localStorage?.getItem(KEY) === "1";
  private shop: StoreState = { query: "", shelf: "All" };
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

  agentPicker(name: string, agent?: string): TemplateResult {
    const { agents, models } = store.state;
    if (!agents) {
      loadAgents();
      return html`<p>${agent ?? "the Wizard default"}. Checking which agents are ready…</p>`;
    }
    const pick = (e: Event) => store.send({ type: "project.agent", data: { name, agent: (e.target as HTMLSelectElement).value } });
    return html`<select class="field" aria-label="Agent for this project" @change=${pick}>
        <option value="" ?selected=${!agent}>the Wizard default</option>
        ${agents.map((a) => html`<option value=${a.name} ?selected=${a.name === agent} ?disabled=${!agentReady(a, models) && a.name !== agent}>
          ${a.name}${agentReady(a, models) ? "" : " (not ready, see Agents)"}</option>`)}
      </select>
      <p>Saved in this project's project.yaml. Commit it so others use the same agent.</p>`;
  }

  show(view: (typeof VIEWS)[number]): void {
    this.view = view;
    if (view === "Agents") loadAgents();
    if (view === "Deliver") store.send({ type: "deliver.get" });
    if (view === "Numbers") store.send({ type: "metrics.get" });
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
      ${this.view === "Rules" ? autonomy(store.state.factory) : this.view === "Agents" ? agentsView(store.state) : ""}
      ${this.view === "Numbers" ? numbersView(store.state.metrics, () => store.send({ type: "metrics.get" })) : ""}
      ${this.view === "Store"
        ? storeView(store.state.factory, this.shop, (next) => ((this.shop = next), this.requestUpdate()), current, (connector, on) =>
            store.send({ type: "project.connector", data: { name: current?.name, connector, on } }))
        : ""}
      ${this.view === "Deliver" ? deliverTab(store.state.deliver, (e) => store.send(e)) : ""}
      ${this.view === "Project" && current
        ? html`<div class="document">
            <p>${current.description}</p>
            <h3>Repos</h3>
            <ul>${current.repos.map((r) => html`<li>${r.github}${r.main ? " (main)" : ""}</li>`)}</ul>
            <h3>Agent</h3>
            ${this.agentPicker(current.name, current.agent)}
            ${current.model ? html`<p>Model: <b>${current.model}</b>, fixed by this project. It wins over the model picked in Agents.</p>` : ""}
            <h3>Threads</h3>
            <p>New threads: ${current.threads.approval === "ask" ? "ask me first" : "lead decides"}.
              Run: ${current.threads.workspace}. Max open: ${current.threads.max_parallel ?? "no limit"}.</p>
          </div>`
        : ""}`, "", true, tools);
  }
}

customElements.define("wizard-projects", ProjectList);
