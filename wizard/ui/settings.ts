// Settings page: what the Wizard is set to on this computer. The event log mode in plain words, the config line that sets it and the
// export command (docs-style code blocks with Copy, docblock.ts), Add note to write a note to the log (notes.ts), each agent with
// its state (sign-in is on the Project page), the update check switch (update.ts), the switches for when the window closes (background.ts), the Motion setting for animations, and the keys as key caps.
import { html, type TemplateResult } from "lit";
import { agentOption } from "./state.ts";
import { loadMotion, MOTIONS, saveMotion, type Motion } from "./motion.ts";
import { noteForm } from "./notes.ts";
import { codeBlock, keyTable } from "./docblock.ts";
import { updateSettings } from "./update.ts";
import { backgroundSettings } from "./background.ts";
import type { DeskEvent, State } from "./types.ts";

const KEYS = [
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
  return keyTable(KEYS);
}

function motionField(): TemplateResult {
  const now = loadMotion();
  const pick = (e: Event) => saveMotion((e.target as HTMLSelectElement).value as Motion);
  return html`<p><label>Animations <select class="field" aria-label="Motion" @change=${pick}>
    ${MOTIONS.map((m) => html`<option value=${m.id} ?selected=${m.id === now}>${m.name}</option>`)}</select></label></p>
    <p>System follows your computer's setting to reduce motion. Off stops every animation.</p>`;
}

export function settingsBody(state: State, send: (event: DeskEvent) => void): TemplateResult {
  return html`<div class="document">
    <h3>Event log</h3>
    <p>${logText(state.log)} To change it, set this line in factory/wizard.yaml:</p>
    ${codeBlock(`event_log: ${state.log?.mode ?? "off"}`, "event log setting")}
    <p>To export the log for research, run this in the repo:</p>
    ${codeBlock("npm run factory -- export-events", "export command")}
    ${noteForm(state, (text) => send({ type: "note.add", session: state.selected, data: { text } }))}
    <h3>Agents</h3>
    <ul>${(state.agents ?? []).map((a) => html`<li>${agentOption(a, state.models)}</li>`)}</ul>
    <p>Pick an agent and sign in on the Project page.</p>
    ${updateSettings(state.update, send)}
    ${backgroundSettings(state.background, send)}
    <h3>Motion</h3>
    ${motionField()}
    <h3>Keys</h3>
    ${keyList()}
  </div>`;
}
