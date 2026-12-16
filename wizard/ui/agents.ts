// Agent setup: the Settings page lists every agent with its setup (the wizard-agents element, so settings.ts needs no import of app.ts),
// so you can sign in before any project exists. The Project page's Agent box is one dropdown of the agents in factory/wizard.yaml, each
// with its state, and under it the setup for the picked agent only: its status, Sign in (a "Sign in with" list when it has several ways),
// an API key folded away, and for local agents the models found in Ollama or LM Studio, with the ones too big for this machine greyed out.
// The pick goes to project.yaml; sign-ins, keys and model picks stay on this machine. Sign-in methods that only read an API key from the
// environment are left out, since the key field covers them.
import { html, nothing, type TemplateResult } from "lit";
import { Light, store } from "./app.ts";
import { agentOption, signInText } from "./state.ts";
import { loader } from "./loader.ts";
import type { AgentStatusView, ProjectView, State } from "./types.ts";

const GB = 1024 ** 3;
const KEY_METHOD = /api[_-]?key/i;

export function loadAgents(): void {
  for (const type of ["agents.get", "models.get", "choices.get", "github.get"]) store.send({ type });
}

function value(e: Event): string {
  return (e.target as HTMLInputElement | HTMLSelectElement).value;
}

function picker(a: AgentStatusView, state: State): TemplateResult {
  const found = state.models?.models ?? [];
  const chosen = state.choices?.models[a.name] ?? "";
  const pick = (e: Event) => store.send({ type: "agents.model", data: { name: a.name, model: value(e) } });
  return html`<label>Model
    <select class="field" @change=${pick}>
      <option value="" ?selected=${!chosen}>as set in wizard.yaml</option>
      ${found.map(
        (m) => html`<option value=${m.id} ?disabled=${!m.fits} ?selected=${m.id === chosen}>
        ${m.id}${m.bytes ? ` (${(m.bytes / GB).toFixed(1)} GB)` : ""}${m.fits ? "" : `, too big: ${m.reason}`}</option>`,
      )}
    </select></label>`;
}

function keyField(a: AgentStatusView, state: State): TemplateResult {
  const saved = state.choices?.keys.includes(a.name);
  const save = (e: Event) => {
    store.send({ type: "agents.key", data: { name: a.name, key: value(e) } });
    (e.target as HTMLInputElement).value = "";
  };
  return html`<label>API key
    <input class="field" type="password" placeholder=${saved ? "saved; type a new one to replace it" : "paste a key, then press Enter"} @change=${save} /></label>`;
}

function signInFor(a: AgentStatusView, waiting: boolean): TemplateResult | typeof nothing {
  if (a.local || a.state === "authenticated" || a.state === "not_required") return nothing;
  const ways = a.methods.filter((m) => !KEY_METHOD.test(`${m.id} ${m.name}`));
  const go = (method: string) => store.send({ type: "agents.signin", data: { name: a.name, method } });
  if (ways.length === 1)
    return html`<button class="button" type="button" title=${ways[0].description} ?disabled=${waiting} @click=${() => go(ways[0].id)}>${ways[0].name}</button>`;
  if (ways.length === 0) return nothing;
  const chosen = (e: Event) => ((e.target as HTMLElement).parentElement?.querySelector("select") as HTMLSelectElement).value;
  return html`<label>Sign in with
      <select class="field" aria-label="Sign in with">${ways.map((m) => html`<option value=${m.id} title=${m.description}>${m.name}</option>`)}</select></label>
    <button class="button" type="button" ?disabled=${waiting} @click=${(e: Event) => go(chosen(e))}>Sign in</button>`;
}

function keyFold(a: AgentStatusView, state: State): TemplateResult {
  const saved = state.choices?.keys.includes(a.name);
  return html`<details class="agent__key"><summary>${saved ? "API key saved" : "Use an API key instead"}</summary>
    ${keyField(a, state)}
    <p>Some providers limit using a personal plan in other apps. An API key always works.</p></details>`;
}

function statusLine(a: AgentStatusView, state: State): TemplateResult | string {
  if (state.signingIn === a.name) return "Finish signing in in the window that opened.";
  return a.state === "checking" && !a.error ? loader("Checking sign-in") : signInText(a, state.models);
}

function agentSetup(a: AgentStatusView, state: State): TemplateResult {
  return html`<p class="agent__status">${statusLine(a, state)}</p>
    <div class="agent__signin">${signInFor(a, state.signingIn === a.name)}</div>
    ${a.key ? keyFold(a, state) : nothing}
    ${a.local && a.model ? picker(a, state) : nothing}
    <button class="button" type="button" @click=${loadAgents}>Check again</button>`;
}

function agentList(state: State): TemplateResult {
  if (!state.agents) return html`<p>${loader("Checking which agents are ready")}</p>`;
  return html`${state.agents.map(
    (a) => html`<section class="agent" aria-label="Agent ${a.name}"><h4>${agentOption(a, state.models)}</h4>${agentSetup(a, state)}</section>`,
  )}
    <p>Sign-ins and keys stay on this computer. Each project picks its agent on the Project page.</p>`;
}

export function agentBox(project: ProjectView, state: State): TemplateResult {
  const { agents, models } = state;
  if (!agents) {
    loadAgents();
    return html`<p>${project.agent ?? "The default agent"}. ${loader("Checking which agents are ready")}</p>`;
  }
  const name = project.agent ?? agents.find((a) => a.default)?.name ?? agents[0]?.name;
  const a = agents.find((x) => x.name === name);
  const pick = (e: Event) => store.send({ type: "project.agent", data: { name: project.name, agent: value(e) } });
  return html`<div class="agent">
    <select class="field" aria-label="Agent for this project" @change=${pick}>
      ${agents.map((x) => html`<option value=${x.name} ?selected=${x.name === name}>${agentOption(x, models)}</option>`)}
      ${a ? nothing : html`<option value=${name ?? ""} selected>${name} · not in wizard.yaml</option>`}
    </select>
    ${a ? agentSetup(a, state) : nothing}
    <p>The pick is saved in project.yaml, so commit it. Sign-ins and keys stay on this computer.</p>
  </div>`;
}

export class AgentList extends Light {
  render(): TemplateResult {
    return agentList(store.state);
  }
}

customElements.define("wizard-agents", AgentList);
