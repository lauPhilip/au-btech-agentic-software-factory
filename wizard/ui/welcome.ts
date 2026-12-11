// First-run welcome in the lead column: four steps from a fresh install to the first task, each ticked from the app's own state,
// so a newcomer sees what is left without reading the docs first.
import { html, type TemplateResult } from "lit";
import { agentReady } from "./state.ts";
import type { State } from "./types.ts";

export interface Step {
  label: string;
  done: boolean;
}

export function steps(state: State): Step[] {
  const tools = state.setup !== undefined && state.setup.every((s) => s.ok);
  const agent = (state.agents ?? []).some((a) => agentReady(a, state.models));
  const project = state.projects.some((p) => p.name === state.project);
  return [
    { label: "Install what the setup bar asks for", done: tools },
    { label: "Pick and sign in to an agent on the Project page", done: agent },
    { label: "Pick a project, or make one with New project", done: project },
    { label: "Start the lead and tell it what you want", done: false },
  ];
}

export function welcome(state: State): TemplateResult {
  return html`<section class="welcome" aria-label="Get started">
    <h3>Get started</h3>
    <ol class="welcome__steps">
      ${steps(state).map((s) => html`<li class=${s.done ? "ok" : ""}><span aria-label=${s.done ? "done" : "to do"}>${s.done ? "✓" : "○"}</span> ${s.label}</li>`)}
    </ol>
    <p>The lead plans the work and starts a thread for each task. You approve what the rules don't allow, and you review every change.</p>
  </section>`;
}
