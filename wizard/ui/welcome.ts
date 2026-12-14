// Today window on the Desktop: what waits for you, with a button that opens it on the Workbench, the open threads with their state (the ones
// that wait first), and until the first lead starts the Get started steps: four steps from a fresh install to the first task, each ticked
// from the app's own state, so a newcomer sees what is left without reading the docs first. STARTERS are the lead chat's first-run tasks.
import { html, nothing, type TemplateResult } from "lit";
import { agentReady } from "./state.ts";
import { waiting } from "./attention.ts";
import type { ConversationView, State } from "./types.ts";

export const STARTERS = ["Explain this repo to me in plain words", "Find a small, safe first task for an agent", "Add a README section on how to run the tests"];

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

export function todayThreads(state: State): ConversationView[] {
  return Object.values(state.threads)
    .filter((t) => t.state !== "done" && t.state !== "stopped")
    .sort((a, b) => Number(b.pending > 0) - Number(a.pending > 0));
}

export function todayBody(state: State, open: (thread?: string) => void): TemplateResult {
  const need = waiting(state);
  const threads = todayThreads(state);
  return html`<div class="today">
    ${need.count > 0
      ? html`<p class="today__need"><b>${need.count} waiting for you.</b> ${need.text}. <button class="button" type="button" @click=${() => open(need.thread)}>Open it</button></p>`
      : html`<p>Nothing waits for you.</p>`}
    <h3>Open threads</h3>
    ${threads.length === 0 ? html`<p>No open threads.</p>` : html`<ul class="list" aria-label="Open threads">
      ${threads.map((t) => html`<li><button type="button" @click=${() => open(t.id)}>${t.title || t.branch}</button> <span class="badge">${t.state}</span></li>`)}
    </ul>`}
    ${Object.keys(state.leads).length === 0 ? welcome(state) : nothing}
  </div>`;
}
