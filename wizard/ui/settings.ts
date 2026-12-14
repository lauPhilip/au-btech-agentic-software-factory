// Settings page: what the Wizard is set to on this computer. The event log mode in plain words and where to change it, the notes saved
// to the log, each agent with its state (sign-in is on the Project page), the Motion setting for animations, and the keys that move between pages.
import { html, type TemplateResult } from "lit";
import { agentOption } from "./state.ts";
import { loadMotion, MOTIONS, saveMotion, type Motion } from "./motion.ts";
import type { State } from "./types.ts";

export const KEYS = [
  ["Ctrl+1 to Ctrl+9", "open a page by its place on the Desktop"],
  ["Escape", "go back to the Desktop"],
  ["Alt+Left and Alt+Right", "move a taskbar button or Desktop icon"],
  ["Delete", "remove a taskbar button"],
  ["Ctrl+= and Ctrl+0", "zoom in and reset the zoom"],
];

export function logText(log: State["log"]): string {
  if (!log || log.mode === "off") return "Off. The Wizard keeps no log of what agents and people do.";
  if (log.mode === "research") return `Research mode, as participant ${log.participant ?? "?"}. The log is kept on this computer and shared for research.`;
  return "On this computer only. Nothing is sent anywhere.";
}

export function keyList(): TemplateResult {
  return html`<dl class="keys">${KEYS.map(([key, what]) => html`<dt><kbd>${key}</kbd></dt><dd>${what}</dd>`)}</dl>`;
}

function motionField(): TemplateResult {
  const now = loadMotion();
  const pick = (e: Event) => saveMotion((e.target as HTMLSelectElement).value as Motion);
  return html`<p><label>Animations <select class="field" aria-label="Motion" @change=${pick}>
    ${MOTIONS.map((m) => html`<option value=${m.id} ?selected=${m.id === now}>${m.name}</option>`)}</select></label></p>
    <p>System follows your computer's setting to reduce motion. Off stops every animation.</p>`;
}

export function settingsBody(state: State): TemplateResult {
  return html`<div class="document">
    <h3>Event log</h3>
    <p>${logText(state.log)} Change it with event_log in factory/wizard.yaml.</p>
    ${state.notes ? html`<p>${state.notes} note${state.notes === 1 ? "" : "s"} saved to the log.</p>` : ""}
    <h3>Agents</h3>
    <ul>${(state.agents ?? []).map((a) => html`<li>${agentOption(a, state.models)}</li>`)}</ul>
    <p>Pick an agent and sign in on the Project page.</p>
    <h3>Motion</h3>
    ${motionField()}
    <h3>Keys</h3>
    ${keyList()}
  </div>`;
}
