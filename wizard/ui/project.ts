// The picked project's details: its description, repos (each one other than the main one can be linked to a folder, cloned with gh or unlinked),
// its agent (one dropdown and its setup), thread settings and the readiness box. Shown on the Project page and, for now, in the projects column.
// It is an element, not a function, so pages.ts can show it without importing app.ts.
import { html, type TemplateResult } from "lit";
import { Light, store } from "./app.ts";
import { agentBox } from "./agents.ts";
import { readinessBox } from "./readiness.ts";

function repoActions(project: string, github: string, state: string): TemplateResult {
  const send = (type: string) => store.send({ type, data: { project, github } });
  const button = (label: string, type: string) => html`<button class="button" type="button" aria-label="${label} ${github}" @click=${() => send(type)}>${label}</button>`;
  return html`<div class="entry__actions">${state === "not linked" ? [button("Link folder", "repo.link"), button("Clone", "repo.clone")] : button("Unlink", "repo.unlink")}</div>`;
}

export class ProjectDetails extends Light {
  render(): TemplateResult {
    const current = store.state.projects.find((p) => p.name === store.state.project);
    if (!current) return html`<p>Pick a project on the Workbench.</p>`;
    return html`<div class="document">
      <p>${current.description}</p>
      <h3>Repos</h3>
      <ul class="repos">${current.repos.map((r) => html`<li>
        <b>${r.github}</b>${r.main ? " (main)" : ""}${r.state ? html` <span class="repos__state repos__state--${r.state.replace(" ", "-")}">${r.state}</span>` : ""}
        ${r.about ? html`<br><span class="repos__about">${r.about}</span>` : ""}
        ${r.state === "read only" ? html`<br><span class="repos__about">No factory/ folder, so the lead can read it but threads cannot start there.</span>` : ""}
        ${r.main || !r.state ? "" : repoActions(current.name, r.github, r.state)}
      </li>`)}</ul>
      <h3>Agent</h3>
      ${agentBox(current, store.state)}
      ${current.model ? html`<p>Model: <b>${current.model}</b>, fixed by this project. It wins over the model picked under the agent.</p>` : ""}
      <h3>Threads</h3>
      <p>New threads: ${current.threads.approval === "ask" ? "ask me first" : "lead decides"}.
        Run: ${current.threads.workspace}. Max open: ${current.threads.max_parallel ?? "no limit"}.</p>
      ${readinessBox(store.state.readiness, () => store.send({ type: "readiness.get" }))}
    </div>`;
  }
}

customElements.define("wizard-project", ProjectDetails);
