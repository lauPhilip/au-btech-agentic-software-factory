// Projects column: the projects found in the repo, with their repos and thread settings. Picking one sets the project the lead works on.
import { html, type TemplateResult } from "lit";
import { Light, store, win } from "./app.ts";

export class ProjectList extends Light {
  render(): TemplateResult {
    const { projects, project } = store.state;
    const current = projects.find((p) => p.name === project);
    const pick = (name: string) => store.apply({ type: "project", data: { name } });
    return win("Projects", html`
      <ul class="list" aria-label="Projects">
        ${projects.length === 0 ? html`<li>No projects yet. Add one in factory/projects/.</li>` : ""}
        ${projects.map((p) => html`<li><button type="button" aria-current=${p.name === project} @click=${() => pick(p.name)}>${p.name}</button></li>`)}
      </ul>
      ${current
        ? html`<div class="document">
            <p>${current.description}</p>
            <h3>Repos</h3>
            <ul>${current.repos.map((r) => html`<li>${r.github}${r.main ? " (main)" : ""}</li>`)}</ul>
            <h3>Threads</h3>
            <p>New threads: ${current.threads.approval === "ask" ? "ask me first" : "lead decides"}.
              Run: ${current.threads.workspace}. Max open: ${current.threads.max_parallel ?? "no limit"}.</p>
          </div>`
        : ""}`);
  }
}

customElements.define("wizard-projects", ProjectList);
