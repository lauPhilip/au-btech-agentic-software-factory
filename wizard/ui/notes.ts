// Research notes on the Settings page: a field that writes a note to the event log, on the open thread if there is one,
// to mark a moment for later, and how many notes are saved. There is no field while the log is off.
import { html, nothing, type TemplateResult } from "lit";
import type { State } from "./types.ts";

export function noteForm(state: State, send: (text: string) => void): TemplateResult | typeof nothing {
  if (!state.log || state.log.mode === "off") return nothing;
  const submit = (e: Event) => {
    e.preventDefault();
    const field = (e.target as HTMLFormElement).elements.namedItem("note") as HTMLInputElement;
    if (field.value.trim()) send(field.value.trim());
    field.value = "";
  };
  return html`<form class="note" @submit=${submit}>
      <input class="field" name="note" aria-label="Note for the log" placeholder="What just happened?" />
      <button class="button" type="submit">Add note</button>
    </form>
    ${state.notes ? html`<p role="status">${state.notes} note${state.notes === 1 ? "" : "s"} saved to the log.</p>` : nothing}`;
}
