// Steps 4 to 6 of the setup page (setup.ts loads wizard-agents): 4 runs the setup and shows each step in a log as it starts and ends, with Try again from a failed step and
// Undo; 5 signs in to an agent with the new factory's settings (the Settings page's wizard-agents list) and picks the project's agent;
// 6 shows the files the setup added, the zones with their owners and the checks, asks your name and email for git when git doesn't know
// them, then commits, with or without a draft pull request, and opens the Wizard on the repo. The main process side is wizard/server/setup-run.ts.
import { html, nothing, type TemplateResult } from "lit";
import type { AgentStatusView, DeskEvent } from "./types.ts";

interface StepView {
  id: string;
  ok: boolean;
  skipped?: boolean;
  log: string[];
}

export interface RunState {
  plan: { id: string; title: string }[];
  results: StepView[];
  running: boolean;
  done: boolean;
  agent?: string;
  summary?: { files: string[]; zones: { name: string; mode: string; owner: string; paths: string[] }[]; who?: Who & { known: boolean } };
  committed?: string;
}

export interface Who {
  name: string;
  email: string;
}

export const NO_RUN: RunState = { plan: [], results: [], running: false, done: false };

export function reduceRun(r: RunState, e: DeskEvent): RunState {
  if (e.type === "setup.plan") return { ...r, plan: e.data as RunState["plan"], running: true, done: false };
  if (e.type === "setup.step") return { ...r, results: [...r.results.filter((x) => x.id !== (e.data as StepView).id), e.data as StepView] };
  if (e.type === "setup.done") return { ...r, running: false, done: e.data === true };
  if (e.type === "setup.undone") return NO_RUN;
  if (e.type === "setup.agent") return { ...r, agent: String(e.data) };
  if (e.type === "setup.summary") return { ...r, summary: e.data as RunState["summary"] };
  if (e.type === "setup.committed") return { ...r, committed: String(e.data) };
  if (e.type === "error") return { ...r, running: false };
  return r;
}

export function logLines(r: RunState): string[] {
  return r.plan.flatMap(({ id, title }, i) => {
    const got = r.results.find((x) => x.id === id);
    if (!got) return [`${r.running && i === r.results.length ? "▶" : " "} ${title}${r.running && i === r.results.length ? " ..." : ""}`];
    return [`${got.ok ? "✓" : "✗"} ${title}${got.skipped ? " (skipped)" : ""}`, ...got.log.map((l) => `    ${l}`)];
  });
}

export function failedAt(r: RunState): number | undefined {
  const i = r.plan.findIndex(({ id }) => r.results.find((x) => x.id === id)?.ok === false);
  return i < 0 ? undefined : i;
}

export function runBody(r: RunState, start: (from?: number) => void, undo: () => void): TemplateResult {
  const failed = failedAt(r);
  return html`<p>The Wizard now copies the factory into your repo on the factory-setup branch, fills in your answers and runs every check.
      Undo puts the repo back the way it was.</p>
    ${r.plan.length ? html`<pre class="setup-log" role="log" aria-label="Setup log">${logLines(r).join("\n")}</pre>` : nothing}
    <p class="setup-row">
      ${r.plan.length ? nothing : html`<button class="button" type="button" @click=${() => start()}>Set up</button>`}
      ${failed !== undefined && !r.running ? html`<button class="button" type="button" @click=${() => start(failed)}>Try again</button>` : nothing}
      ${r.results.length && !r.running ? html`<button class="button" type="button" @click=${undo}>Undo</button>` : nothing}
    </p>
    ${r.done ? html`<p role="status">Done. Every step passed.</p>` : nothing}`;
}

export function agentBody(r: RunState, agents: AgentStatusView[], pick: (agent: string) => void): TemplateResult {
  const chosen = r.agent ?? agents.find((a) => a.default)?.name ?? "";
  return html`<p>Pick the agent for your first project, and sign in to it. Your sign-in stays on this computer, and the Wizard uses it from now on.</p>
    <p><label>Agent for the project
      <select class="field" aria-label="Agent for the project" @change=${(e: Event) => pick((e.target as HTMLSelectElement).value)}>
        ${agents.map((a) => html`<option value=${a.name} ?selected=${a.name === chosen}>${a.name}</option>`)}
      </select></label></p>
    <wizard-agents></wizard-agents>
    <p>You can also sign in later, on the Settings page.</p>`;
}

function whoFields(who: Who & { known: boolean }): TemplateResult {
  return html`<p>git needs your name and email for the commit. They are saved for git on this PC.</p>
    <p class="setup-row"><label>Your name <input class="field" id="git-name" .value=${who.name} /></label>
      <label>Your email <input class="field" id="git-email" type="email" .value=${who.email} /></label></p>`;
}

function given(): Who | undefined {
  const value = (id: string) => (document.getElementById(id) as HTMLInputElement | null)?.value;
  const [name, email] = [value("git-name"), value("git-email")];
  return name === undefined || email === undefined ? undefined : { name, email };
}

export function shareBody(r: RunState, github: string | undefined, commit: (pr: boolean, who?: Who) => void, open: () => void): TemplateResult {
  const s = r.summary;
  const checks = r.results.find((x) => x.id === "check")?.log ?? [];
  return html`${
    s
      ? html`<p><b>${s.files.length} files added or changed.</b> Check the zones: who owns each part of the code, and whether agents ask first (manual) or not (auto).</p>
        <div class="scroll"><table class="setup-zones"><tr><th>Zone</th><th>Paths</th><th>Mode</th><th>Owner</th></tr>
          ${s.zones.map((z) => html`<tr><td>${z.name}</td><td>${z.paths.join(", ")}</td><td>${z.mode}</td><td>${z.owner}</td></tr>`)}</table></div>
        <p>Change them later in factory/autonomy.yaml.</p>`
      : html`<p>Reading what changed ...</p>`
  }
    ${checks.length ? html`<details><summary>Checks</summary><pre class="setup-log">${checks.join("\n")}</pre></details>` : nothing}
    ${
      r.committed === undefined
        ? html`${s?.who && !s.who.known ? whoFields(s.who) : nothing}<p class="setup-row">
          <button class="button" type="button" ?disabled=${!github} title=${github ? "" : "The repo has no GitHub remote"} @click=${() => commit(true, given())}>Commit and open a draft PR</button>
          <button class="button" type="button" @click=${() => commit(false, given())}>Commit only</button></p>`
        : html`<p role="status">${r.committed}</p>
          <p><button class="button" type="button" @click=${open}>Open the Wizard</button></p>`
    }`;
}
