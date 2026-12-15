// Today window on the Desktop: what waits for you, with a button that opens it on the Workbench, the open threads with their state (the ones
// that wait first), and until the first lead starts the Get started steps: four steps from a fresh install to the first task, each ticked
// from the app's own state, so a newcomer sees what is left without reading the docs first. A step ticks only on a sure state: an agent whose
// sign-in is unknown, or GitHub not signed in, is not done. A step with a page is a button that opens it. STARTERS are the lead chat's first-run tasks.
// A line on the triggers that are on says how many issues they took today and which paused, with a button to the Triggers page.
import { html, nothing, type TemplateResult } from "lit";
import type { AgentStatusView, LocalModelsView } from "./types.ts";
import { waiting } from "./attention.ts";
import type { ConversationView, State } from "./types.ts";

export const STARTERS = [
  "Explain this repo to me in plain words",
  "Find a small, safe first task for an agent",
  "Add a README section on how to run the tests",
];

export interface Step {
  label: string;
  done: boolean;
  page?: string;
}

export function signedIn(a: AgentStatusView, models?: LocalModelsView): boolean {
  if (a.error) return false;
  if (a.local) return !!(models?.ollama || models?.lmstudio);
  return a.state === "authenticated" || a.state === "not_required";
}

export function steps(state: State): Step[] {
  const project = state.projects.some((p) => p.name === state.project);
  const agent = (state.agents ?? []).some((a) => signedIn(a, state.models));
  const tools = state.setup !== undefined && state.setup.every((s) => s.ok) && state.github?.signedIn === true;
  return [
    { label: "Make a project on the Project page, or pick one in the header", done: project, page: "project" },
    { label: "Sign in to an agent on the Project page", done: agent, page: "project" },
    { label: "Install what the bar at the top asks for, and sign in to GitHub", done: tools },
    { label: "Ask the lead for a first task on the Workbench", done: false, page: "workbench" },
  ];
}

export function welcome(state: State, go: (page: string) => void = () => undefined): TemplateResult {
  const label = (s: Step) => (s.page ? html`<button type="button" class="link" @click=${() => go(s.page!)}>${s.label}</button>` : s.label);
  return html`<section class="welcome" aria-label="Get started">
    <h3>Get started</h3>
    <ol class="welcome__steps">
      ${steps(state).map((s) => html`<li class=${s.done ? "ok" : ""}><span aria-label=${s.done ? "done" : "to do"}>${s.done ? "✓" : "○"}</span> ${label(s)}</li>`)}
    </ol>
    <p>The lead plans the work and starts a thread for each task. You approve what the rules don't allow, and you review every change.</p>
  </section>`;
}

export function todayThreads(state: State): ConversationView[] {
  return Object.values(state.threads)
    .filter((t) => t.state !== "done" && t.state !== "stopped")
    .sort((a, b) => Number(b.pending > 0) - Number(a.pending > 0));
}

function triggersLine(state: State, go?: (page: string) => void): TemplateResult | typeof nothing {
  const on = (state.triggers?.triggers ?? []).filter((t) => t.enabled);
  if (on.length === 0) return nothing;
  const today = on.reduce((n, t) => n + t.today, 0);
  const paused = on.filter((t) => t.paused).map((t) => t.name);
  const button = go ? html` <button class="button" type="button" @click=${() => go("night")}>Open Triggers</button>` : nothing;
  return html`<p class="today__triggers">Triggers: ${on.length} on, ${today} issue(s) today${paused.length ? `, paused: ${paused.join(", ")}` : ""}.${button}</p>`;
}

export function todayBody(state: State, open: (thread?: string) => void, go?: (page: string) => void): TemplateResult {
  const need = waiting(state);
  const threads = todayThreads(state);
  return html`<div class="today">
    ${
      need.count > 0
        ? html`<p class="today__need"><b>${need.count} waiting for you.</b> ${need.text}. <button class="button" type="button" @click=${() => open(need.thread)}>Open it</button></p>`
        : html`<p>Nothing waits for you.</p>`
    }
    ${triggersLine(state, go)}
    <h3>Open threads</h3>
    ${
      threads.length === 0
        ? html`<p>No open threads.</p>`
        : html`<ul class="list" aria-label="Open threads">
      ${threads.map((t) => html`<li><button type="button" @click=${() => open(t.id)}>${t.title || t.branch}</button> <span class="badge">${t.state}</span></li>`)}
    </ul>`
    }
    ${Object.keys(state.leads).length === 0 ? welcome(state, go) : nothing}
  </div>`;
}
