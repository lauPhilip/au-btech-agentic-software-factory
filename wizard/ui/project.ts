// The picked project's details: its description, repos (each one other than the main one can be linked to a folder, cloned with gh or unlinked),
// its agent (one dropdown and its setup), thread settings, the Context box and the readiness box. Shown on the Project page.
// New project opens a short form that writes factory/projects/<name>/.
// It is an element, not a function, so pages.ts can show it without importing app.ts.
import { html, type TemplateResult } from "lit";
import { Light, store } from "./app.ts";
import { agentBox } from "./agents.ts";
import { readinessBox } from "./readiness.ts";
import { contextBox } from "./context.ts";

function repoActions(project: string, github: string, state: string): TemplateResult {
  const send = (type: string) => store.send({ type, data: { project, github } });
  const button = (label: string, type: string) =>
    html`<button class="button" type="button" aria-label="${label} ${github}" @click=${() => send(type)}>${label}</button>`;
  return html`<div class="entry__actions">${state === "not linked" ? [button("Link folder", "repo.link"), button("Clone", "repo.clone")] : button("Unlink", "repo.unlink")}</div>`;
}

export class ProjectDetails extends Light {
  private adding = false;
  private asked = "";
  private reading?: string;
  private draft = { name: "", description: "", github: "" };

  open(): void {
    this.adding = true;
    this.draft.github ||= store.state.origin ?? "";
    this.requestUpdate();
  }

  newProject(): TemplateResult {
    if (!this.adding) return html`<button class="button" type="button" @click=${() => this.open()}>New project</button>`;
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

  render(): TemplateResult {
    const current = store.state.projects.find((p) => p.name === store.state.project);
    if (!current) return html`${this.newProject()}<p>Pick a project in the header.</p>`;
    if (this.asked !== current.name) {
      this.asked = current.name;
      store.send({ type: "context.get", data: { project: current.name } });
    }
    const context = store.state.context?.project === current.name ? store.state.context : undefined;
    return html`${this.newProject()}<div class="document">
      <p>${current.description}</p>
      <h3>Repos</h3>
      <ul class="repos">${current.repos.map(
        (r) => html`<li>
        <b>${r.github}</b>${r.main ? " (main)" : ""}${r.state ? html` <span class="repos__state repos__state--${r.state.replace(" ", "-")}">${r.state}</span>` : ""}
        ${r.about ? html`<br><span class="repos__about">${r.about}</span>` : ""}
        ${r.state === "read only" ? html`<br><span class="repos__about">No factory/ folder, so the lead can read it but threads cannot start there.</span>` : ""}
        ${r.main || !r.state ? "" : repoActions(current.name, r.github, r.state)}
      </li>`,
      )}</ul>
      <h3>Agent</h3>
      ${agentBox(current, store.state)}
      ${current.model ? html`<p>Model: <b>${current.model}</b>, fixed by this project. It wins over the model picked under the agent.</p>` : ""}
      <h3>Threads</h3>
      <p>New threads: ${current.threads.approval === "ask" ? "ask me first" : "lead decides"}.
        Run: ${current.threads.workspace}. Max open: ${current.threads.max_parallel ?? "no limit"}.</p>
      ${contextBox(context, this.reading, (name) => ((this.reading = this.reading === name ? undefined : name), this.requestUpdate()))}
      ${readinessBox(store.state.readiness, (run) => store.send({ type: "readiness.get", data: { run } }), store.state.readinessRunning)}
    </div>`;
  }
}

customElements.define("wizard-project", ProjectDetails);
