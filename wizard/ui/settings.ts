// Settings page: what the Wizard is set to on this computer. The event log mode in plain words and where to change it, the notes saved
// to the log, each agent with its state (sign-in is on the Project page), and the keys that move between pages.
import { html, type TemplateResult } from "lit";
import { agentOption } from "./state.ts";
import type { State } from "./types.ts";

export const KEYS = [
  ["Ctrl+1 to Ctrl+9", "open a page from the Desktop"],
  ["Escape", "go back to the Desktop"],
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

export function settingsBody(state: State): TemplateResult {
  return html`<div class="document">
    <h3>Event log</h3>
    <p>${logText(state.log)} Change it with event_log in factory/wizard.yaml.</p>
    ${state.notes ? html`<p>${state.notes} note${state.notes === 1 ? "" : "s"} saved to the log.</p>` : ""}
    <h3>Agents</h3>
    <ul>${(state.agents ?? []).map((a) => html`<li>${agentOption(a, state.models)}</li>`)}</ul>
    <p>Pick an agent and sign in on the Project page.</p>
    <h3>Keys</h3>
    ${keyList()}
  </div>`;
}
