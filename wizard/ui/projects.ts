// Projects column: the projects found in the repo, with their agent, repos and thread settings. Picking one sets the project the lead works on.
import { html, type TemplateResult } from "lit";
import { Light, store, win } from "./app.ts";
import { autonomy, connectors } from "./factory.ts";

const VIEWS = ["Project", "Rules", "Connectors"] as const;

export class ProjectList extends Light {
  private view: (typeof VIEWS)[number] = "Project";

  render(): TemplateResult {
    const { projects, project } = store.state;
    const current = projects.find((p) => p.name === project);
    const pick = (name: string) => store.apply({ type: "project", data: { name } });
    return win("Projects", html`
      <ul class="list" aria-label="Projects">
        ${projects.length === 0 ? html`<li>No projects yet. Add one in factory/projects/.</li>` : ""}
        ${projects.map((p) => html`<li><button type="button" aria-current=${p.name === project} @click=${() => pick(p.name)}>${p.name}</button></li>`)}
      </ul>
      <div class="tabs" role="tablist">
        ${VIEWS.map((v) => html`<button type="button" role="tab" class="tabs__tab" aria-selected=${this.view === v} @click=${() => ((this.view = v), this.requestUpdate())}>${v}</button>`)}
      </div>
      ${this.view === "Rules" ? autonomy(store.state.factory) : this.view === "Connectors" ? connectors(store.state.factory) : ""}
      ${this.view === "Project" && current
        ? html`<div class="document">
            <p>${current.description}</p>
            <h3>Repos</h3>
            <ul>${current.repos.map((r) => html`<li>${r.github}${r.main ? " (main)" : ""}</li>`)}</ul>
            <h3>Agent</h3>
            <p>${current.agent ?? "the Wizard default"}. Set it with agent: in project.yaml.</p>
            <h3>Threads</h3>
            <p>New threads: ${current.threads.approval === "ask" ? "ask me first" : "lead decides"}.
              Run: ${current.threads.workspace}. Max open: ${current.threads.max_parallel ?? "no limit"}.</p>
          </div>`
        : ""}`);
  }
}

customElements.define("wizard-projects", ProjectList);
