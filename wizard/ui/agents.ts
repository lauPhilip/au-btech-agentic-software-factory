// Agent setup: the Project tab's Agent box is one dropdown of the agents in factory/wizard.yaml, each with its state, and under it the setup
// for the picked agent only: its status, Sign in (a "Sign in with" list when it has several ways), an API key folded away, and for local agents
// the models found in Ollama or LM Studio, with the ones too big for this machine greyed out. The pick goes to project.yaml; sign-ins, keys and
// model picks stay on this machine. Sign-in methods that only read an API key from the environment are left out, since the key field covers them.
// The older Agents view lists every agent and GitHub at once.
import { html, nothing, type TemplateResult } from "lit";
import { store } from "./app.ts";
import { agentOption, githubText, signInText } from "./state.ts";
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
      ${found.map((m) => html`<option value=${m.id} ?disabled=${!m.fits} ?selected=${m.id === chosen}>
        ${m.id}${m.bytes ? ` (${(m.bytes / GB).toFixed(1)} GB)` : ""}${m.fits ? "" : `, too big: ${m.reason}`}</option>`)}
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

function row(a: AgentStatusView, state: State): TemplateResult {
  const signIn = (method: string) => store.send({ type: "agents.signin", data: { name: a.name, method } });
  const waiting = state.signingIn === a.name;
  return html`<li class="card">
    <h3>${a.name} ${a.local ? html`<span class="badge">LOCAL</span>` : nothing}</h3>
    <p>${waiting ? "Finish signing in in the window that opened." : signInText(a, state.models)}</p>
    ${a.local ? nothing : html`<div class="agent__signin">${a.methods.filter((m) => !KEY_METHOD.test(`${m.id} ${m.name}`)).map((m) => html`<button class="button" type="button" title=${m.description} ?disabled=${waiting} @click=${() => signIn(m.id)}>${m.name}</button>`)}</div>`}
    ${a.key ? keyField(a, state) : nothing}
    ${a.local && a.model ? picker(a, state) : nothing}
  </li>`;
}

function githubRow(state: State): TemplateResult {
  const g = state.github;
  const waiting = state.signingIn === "github";
  return html`<li class="card">
    <h3>GitHub</h3>
    <p>${waiting ? "Finish signing in in the window that opened." : githubText(g)}</p>
    ${g?.installed && !g.signedIn ? html`<div class="agent__signin"><button class="button" type="button" ?disabled=${waiting} @click=${() => store.send({ type: "github.signin" })}>Sign in to GitHub</button></div>` : nothing}
  </li>`;
}

export function agentsView(state: State): TemplateResult {
  if (!state.agents) return html`<div class="document"><p>Checking your agents…</p></div>`;
  return html`<div class="document">
    <ul class="list" aria-label="Agents">${githubRow(state)}${state.agents.map((a) => row(a, state))}</ul>
    <p>Some providers limit using a personal plan in other apps. An API key always works. Keys and model picks stay on this machine.</p>
    <button class="button" type="button" @click=${loadAgents}>Check again</button>
  </div>`;
}

function signInFor(a: AgentStatusView, waiting: boolean): TemplateResult | typeof nothing {
  if (a.local || a.state === "authenticated" || a.state === "not_required") return nothing;
  const ways = a.methods.filter((m) => !KEY_METHOD.test(`${m.id} ${m.name}`));
  const go = (method: string) => store.send({ type: "agents.signin", data: { name: a.name, method } });
  if (ways.length === 1) return html`<button class="button" type="button" title=${ways[0].description} ?disabled=${waiting} @click=${() => go(ways[0].id)}>${ways[0].name}</button>`;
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

export function agentBox(project: ProjectView, state: State): TemplateResult {
  const { agents, models } = state;
  if (!agents) {
    loadAgents();
    return html`<p>${project.agent ?? "The default agent"}. Checking which agents are ready…</p>`;
  }
  const name = project.agent ?? agents.find((a) => a.default)?.name ?? agents[0]?.name;
  const a = agents.find((x) => x.name === name);
  const pick = (e: Event) => store.send({ type: "project.agent", data: { name: project.name, agent: value(e) } });
  return html`<div class="agent">
    <select class="field" aria-label="Agent for this project" @change=${pick}>
      ${agents.map((x) => html`<option value=${x.name} ?selected=${x.name === name}>${agentOption(x, models)}</option>`)}
      ${a ? nothing : html`<option value=${name ?? ""} selected>${name} · not in wizard.yaml</option>`}
    </select>
    ${a
      ? html`<p class="agent__status">${state.signingIn === a.name ? "Finish signing in in the window that opened." : signInText(a, models)}</p>
        <div class="agent__signin">${signInFor(a, state.signingIn === a.name)}</div>
        ${a.key ? keyFold(a, state) : nothing}
        ${a.local && a.model ? picker(a, state) : nothing}
        <button class="button" type="button" @click=${loadAgents}>Check again</button>`
      : nothing}
    <p>The pick is saved in project.yaml, so commit it. Sign-ins and keys stay on this computer.</p>
  </div>`;
}
