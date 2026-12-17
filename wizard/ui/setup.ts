// Setup window page (setup.html): sets up a new factory in six steps, shown as a strip at the top: 1 tools (with Install and Repair,
// tools.ts), first because a clean PC has no git or gh yet, 2 your code (pick a folder or clone from GitHub), 3 questions (setup-form.ts, from copier.yml), 4 set up, 5 agent, 6 check and
// share. The agent comes after the setup, so its sign-in uses the new factory's own agent settings and carries over to the Wizard.
// Next stays off until a step is done. It reuses the Wizard's store for the tool list and errors, and keeps its own state for the rest.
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
import { answersProblem, questions, questionsBody, type Answers } from "./setup-form.ts";
import copierYml from "../../copier.yml?raw";
import { agentBody, NO_RUN, reduceRun, runBody, shareBody, type RunState } from "./setup-run.ts";
import { loadAgents } from "./agents.ts";

export const STEPS = ["Tools", "Your code", "Questions", "Set up", "Agent", "Check and share"];
const QUESTIONS = questions(copierYml);
const NEEDED = ["Node", "npx", "git", "uv"];

export interface Folder {
  path: string;
  problem?: string;
  github?: string;
  name?: string;
  hosts?: string[];
}

export interface SetupState {
  step: number;
  folder?: Folder;
  cloning?: string;
  github: string;
  answers: Answers;
  run: RunState;
}

export function reduceSetup(state: SetupState, e: DeskEvent): SetupState {
  const s = { ...state, run: reduceRun(state.run, e) };
  if (e.type === "setup.folder") {
    const folder = e.data as Folder;
    return { ...s, folder, cloning: undefined, answers: { ...s.answers, name: folder.name ?? s.answers.name } };
  }
  if (e.type === "setup.whoami" && !s.answers.values.owner) return { ...s, answers: { ...s.answers, values: { ...s.answers.values, owner: String(e.data) } } };
  if (e.type === "setup.cloning") return { ...s, cloning: String(e.data) };
  if (e.type === "error") return { ...s, cloning: undefined };
  return s;
}

export function canGoOn(s: SetupState, tools = store.state.setup): boolean {
  if (s.step === 0) return !!tools && NEEDED.every((n) => tools.find((t) => t.name === n)?.ok);
  if (s.step === 1) return !!s.folder && !s.folder.problem;
  if (s.step === 2) return !answersProblem(s.answers, s.folder?.github, QUESTIONS);
  if (s.step === 3) return s.run.done;
  return s.step === 4;
}

export class WizardSetup extends Light {
  private s: SetupState = { step: 0, github: "", answers: { values: {}, name: "", description: "", hosts: true }, run: NO_RUN };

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

  private next(): void {
    const { step, folder } = this.s;
    if (step === 1) store.send({ type: "setup.whoami" });
    if (step === 3) loadAgents();
    if (step === 4) store.send({ type: "setup.summary", data: { dir: folder?.path } });
    this.set({ step: step + 1 });
  }

  private start(from?: number): void {
    const { folder, answers } = this.s;
    const values = Object.fromEntries(QUESTIONS.map((q) => [q.key, answers.values[q.key] ?? q.default ?? ""]));
    const project = {
      name: answers.name,
      description: answers.description,
      github: folder?.github ?? "",
      hosts: answers.hosts ? (folder?.hosts ?? []) : [],
      agent: "",
    };
    const run = from === undefined ? NO_RUN : this.s.run;
    this.set({ run: { ...run, running: true } });
    store.send({
      type: "setup.run",
      data: { dir: folder?.path, answers: { organisation: values.organisation, owner: values.owner, mode: values.starting_mode }, project, from },
    });
  }

  private later(): TemplateResult {
    const dir = this.s.folder?.path;
    const send = (type: string, data: object) => store.send({ type, data: { dir, ...data } });
    if (this.s.step === 3)
      return runBody(
        this.s.run,
        (from) => this.start(from),
        () => send("setup.undo", {}),
      );
    if (this.s.step === 4) return agentBody(this.s.run, store.state.agents ?? [], (agent) => send("setup.agent", { agent }));
    return shareBody(
      this.s.run,
      this.s.folder?.github,
      (pr, who) => send("setup.commit", { pr, who }),
      () => store.send({ type: "setup.open", data: { repo: dir } }),
    );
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
    return html`<p>Setup needs these tools. GitHub CLI and the GitHub sign-in are only needed to clone and to open pull requests.</p>
      <ul class="setup-tools">
        ${items.map((t) => (t.ok ? html`<li><b>${t.name}:</b> ${typeof t.install === "string" ? "signed in" : "found"}</li>` : setupItem(t, send)))}
        ${npxBroken(store.state.agents) ? repairItem(send) : nothing}
      </ul>
      <p><button class="button" type="button" @click=${() => send({ type: "setup.get" })}>Check again</button></p>`;
  }

  private body(): TemplateResult {
    if (this.s.step === 0) return this.tools();
    if (this.s.step === 1) return this.code();
    if (this.s.step === 2) {
      const problem = answersProblem(this.s.answers, this.s.folder?.github, QUESTIONS);
      return html`${questionsBody(this.s.answers, this.s.folder?.hosts ?? [], (answers) => this.set({ answers }), QUESTIONS)}
        ${problem ? html`<p class="setup-hint" role="status">${problem}</p>` : nothing}`;
    }
    return this.later();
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
            <button class="button" type="button" ?disabled=${step === 0 || this.s.run.running || (step === 3 && this.s.run.results.length > 0)} @click=${() => this.set({ step: step - 1 })}>Back</button>
            ${step < 5 ? html`<button class="button" type="button" ?disabled=${!canGoOn(this.s)} @click=${() => this.next()}>Next</button>` : nothing}
          </div>`,
        )}
      </main>
    </div>`;
  }
}

customElements.define("wizard-setup", WizardSetup);
