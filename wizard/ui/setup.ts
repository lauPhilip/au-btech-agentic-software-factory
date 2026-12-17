// Setup window page (setup.html): sets up a new factory in six steps, shown as a strip at the top: 1 your code (pick a folder or clone
// from GitHub), 2 tools (with Install and Repair, tools.ts), 3 agent, 4 questions, 5 set up, 6 check and share. Next stays off until a step
// is done. It reuses the Wizard's store for the tool list and errors, and keeps its own state for what only setup has (the folder).
// The main process side is wizard/server/setup-flow.ts; the styles are in styles/_setup.scss.
import "@fontsource/pixelify-sans/latin-400.css";
import "@fontsource/pixelify-sans/latin-600.css";
import "@fontsource/vt323/latin-400.css";
import "./digits.css";
import "./wizard.scss";
import { html, nothing, type TemplateResult } from "lit";
import logo from "../../brand/logo/twin-stacks.svg";
import { Light, store, win } from "./app.ts";
import { setupItem, repairItem, npxBroken } from "./tools.ts";
import { captionButtons } from "./caption.ts";
import type { Bridge } from "./state.ts";
import type { DeskEvent } from "./types.ts";

export const STEPS = ["Your code", "Tools", "Agent", "Questions", "Set up", "Check and share"];
const NEEDED = ["Node", "npx", "git", "uv"];

export interface Folder {
  path: string;
  problem?: string;
  github?: string;
}

export interface SetupState {
  step: number;
  folder?: Folder;
  cloning?: string;
  github: string;
}

export function reduceSetup(s: SetupState, e: DeskEvent): SetupState {
  if (e.type === "setup.folder") return { ...s, folder: e.data as Folder, cloning: undefined };
  if (e.type === "setup.cloning") return { ...s, cloning: String(e.data) };
  if (e.type === "error") return { ...s, cloning: undefined };
  return s;
}

export function canGoOn(s: SetupState, tools = store.state.setup): boolean {
  if (s.step === 0) return !!s.folder && !s.folder.problem;
  if (s.step === 1) return !!tools && NEEDED.every((n) => tools.find((t) => t.name === n)?.ok);
  return false;
}

export class WizardSetup extends Light {
  private s: SetupState = { step: 0, github: "" };

  connectedCallback(): void {
    super.connectedCallback();
    const bridge = (globalThis as { wizard?: Bridge }).wizard;
    bridge?.onEvent((e) => {
      this.s = reduceSetup(this.s, e);
      store.apply(e);
    });
    store.send({ type: "setup.get" });
  }

  private set(next: Partial<SetupState>): void {
    this.s = { ...this.s, ...next };
    this.requestUpdate();
  }

  private code(): TemplateResult {
    const f = this.s.folder;
    const clone = (e: Event) => {
      e.preventDefault();
      store.send({ type: "setup.clone", data: { github: this.s.github } });
    };
    return html`<p>Pick the repo you want agents to work on. The Wizard adds the factory on a new branch, factory-setup, so nothing changes on your main branch until you merge it.</p>
      <p><button class="button" type="button" @click=${() => store.send({ type: "setup.pick" })}>Pick a folder</button></p>
      <form class="setup-clone" @submit=${clone}>
        <label>Or clone from GitHub <input class="field" aria-label="GitHub repo to clone" placeholder="owner/name" .value=${this.s.github}
          @input=${(e: Event) => this.set({ github: (e.target as HTMLInputElement).value })} /></label>
        <button class="button" type="submit" ?disabled=${!this.s.github.trim()}>Clone</button>
      </form>
      ${this.s.cloning ? html`<p role="status">Cloning into ${this.s.cloning} ...</p>` : nothing}
      ${
        f
          ? html`<p class="setup-folder ${f.problem ? "setup-folder--bad" : ""}" role="status"><b>${f.path}</b><br />
            ${f.problem ?? (f.github ? `Ready. It comes from ${f.github} on GitHub.` : "Ready. It has no GitHub remote yet, so the Wizard can't open pull requests for it.")}</p>`
          : nothing
      }`;
  }

  private tools(): TemplateResult {
    const items = store.state.setup ?? [];
    const send = (e: DeskEvent) => store.send(e);
    return html`<p>Setup needs these tools. GitHub CLI is only needed to clone and to open pull requests.</p>
      <ul class="setup-tools">
        ${items.map((t) => (t.ok ? html`<li><b>${t.name}:</b> found</li>` : setupItem(t, send)))}
        ${npxBroken(store.state.agents) ? repairItem(send) : nothing}
      </ul>
      <p><button class="button" type="button" @click=${() => send({ type: "setup.get" })}>Check again</button></p>`;
  }

  private body(): TemplateResult {
    if (this.s.step === 0) return this.code();
    if (this.s.step === 1) return this.tools();
    return html`<p>Coming soon.</p>`;
  }

  render(): TemplateResult {
    const { step } = this.s;
    const mac = navigator.userAgent.includes("Mac");
    return html`<div class="wizard setup-page">
      <header class="appbar ${mac ? "appbar--mac" : ""}">
        <h1 class="appbar__brand"><img src=${logo} width="36" height="36" alt="" />SET UP A NEW FACTORY</h1>
        ${store.state.error ? html`<span class="error">${store.state.error}</span>` : nothing}
        ${captionButtons(mac, (e) => store.send(e))}
      </header>
      <main class="setup-main">
        <ol class="setup-steps" aria-label="Steps">
          ${STEPS.map((name, i) => html`<li class=${i < step ? "done" : i === step ? "now" : ""} aria-current=${i === step ? "step" : "false"}>${i + 1} ${name}</li>`)}
        </ol>
        ${win(
          `${step + 1} ${STEPS[step]}`,
          html`${this.body()}
          <div class="setup-nav">
            <button class="button" type="button" ?disabled=${step === 0} @click=${() => this.set({ step: step - 1 })}>Back</button>
            <button class="button" type="button" ?disabled=${!canGoOn(this.s)} @click=${() => this.set({ step: step + 1 })}>Next</button>
          </div>`,
        )}
      </main>
    </div>`;
  }
}

customElements.define("wizard-setup", WizardSetup);
