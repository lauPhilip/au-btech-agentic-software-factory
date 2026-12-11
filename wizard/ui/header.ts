// Header bar parts for the Wizard: the project picker (it sets the project the lead and every page work on), and an error from the agent
// with a plain next step when it is about signing in.
import { html, nothing, type TemplateResult } from "lit";
import type { State } from "./types.ts";

const SIGN_IN = "Sign in first: run `claude` and type /login, or set ANTHROPIC_API_KEY. Then restart the Wizard.";

export function explain(error: string): string {
  return /auth/i.test(error) ? `${error}. ${SIGN_IN}` : error;
}

export function projectPicker(state: State, pick: (name: string) => void): TemplateResult | typeof nothing {
  if (state.projects.length === 0) return nothing;
  return html`<select class="field appbar__project" aria-label="Project" @change=${(e: Event) => pick((e.target as HTMLSelectElement).value)}>
    ${state.project ? nothing : html`<option value="" selected disabled>Pick a project</option>`}
    ${state.projects.map((p) => html`<option value=${p.name} ?selected=${p.name === state.project}>${p.name}</option>`)}
  </select>`;
}
