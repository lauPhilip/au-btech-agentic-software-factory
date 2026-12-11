// Projects column: the projects found in the repo, and under them the picked project's details, the same as on the Project page (project.ts).
// Picking one sets the project the lead works on. Night, Rules, Store, Numbers and Deliver are pages on the Desktop.
// The column can be collapsed to a thin strip; the choice is kept in local storage.
import { html, type TemplateResult } from "lit";
import { Light, store, win } from "./app.ts";
import "./project.ts";

const KEY = "wizard.projects.collapsed";

export class ProjectList extends Light {
  private collapsed = globalThis.localStorage?.getItem(KEY) === "1";

  toggle(): void {
    this.collapsed = !this.collapsed;
    globalThis.localStorage?.setItem(KEY, this.collapsed ? "1" : "0");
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
      <wizard-project></wizard-project>`, "", true, tools);
  }
}

customElements.define("wizard-projects", ProjectList);
