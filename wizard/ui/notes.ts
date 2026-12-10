// Research support in the header: which event log mode is on (so a participant always knows), and Add note, which writes a note to the
// log, on the open thread if there is one, to mark a moment for later.
import { html, nothing, type TemplateResult } from "lit";
import type { State } from "./types.ts";

export function logLabel(log: State["log"]): string {
  if (!log) return "";
  if (log.mode === "off") return "Log: off";
  if (log.mode === "research") return `Log: research (${log.participant ?? "?"})`;
  return "Log: on this computer";
}

export function noteBar(state: State, open: boolean, toggle: () => void, send: (text: string) => void): TemplateResult {
  const label = logLabel(state.log);
  if (!label) return html``;
  const submit = (e: Event) => {
    e.preventDefault();
    const field = (e.target as HTMLFormElement).elements.namedItem("note") as HTMLInputElement;
    if (field.value.trim()) send(field.value.trim());
    toggle();
  };
  return html`<span class="appbar__log label" title="The event log stays on this computer. See docs/research.md.">${label}</span>
    ${state.log?.mode === "off" ? nothing : open
      ? html`<form class="appbar__note" @submit=${submit}><input class="field" name="note" aria-label="Note for the log" placeholder="What just happened?" />
          <button class="button" type="submit">Save note</button></form>`
      : html`<button type="button" class="appbar__item" @click=${toggle}>Add note</button>`}
    ${state.notes ? html`<span class="label" role="status">${state.notes} note${state.notes === 1 ? "" : "s"} saved</span>` : nothing}`;
}
