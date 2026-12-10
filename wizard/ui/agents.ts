// Agents view: each agent from factory/wizard.yaml with its sign-in status, Sign in buttons, an API key field, and for local agents the
// models found in Ollama or LM Studio, with the ones too big for this machine greyed out. Picks and keys stay on this machine.
// Sign-in methods that only read an API key from the environment are left out, since the API key field covers them. GitHub comes first,
// because the lead and threads need it to open issues and pull requests.
import { html, nothing, type TemplateResult } from "lit";
import { store } from "./app.ts";
import { githubText, signInText } from "./state.ts";
import type { AgentStatusView, State } from "./types.ts";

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
