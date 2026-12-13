// Stop switch in the Wizard header: Stop all stops every running turn and blocks new threads; Resume lifts it. While stopped a banner says why.
// When the stop comes from a factory/STOP file in the repo, Resume only works after the file is deleted (see wizard/server/stop.ts).
// Stop all is a raised button with red text on the light accent, like "Waiting for you", so it passes the contrast check. The stop line drops in (styles/_motion.scss).
import { html, type TemplateResult } from "lit";
import type { DeskEvent, State } from "./types.ts";

export function reduceBrake(state: State, event: DeskEvent): State {
  if (event.type === "factory.stopped") return { ...state, stopped: String((event.data as { reason?: unknown } | undefined)?.reason ?? "") || "Stopped." };
  if (event.type === "factory.resumed") return { ...state, stopped: undefined, error: undefined };
  return state;
}

export function brakeBar(state: State, send: (event: DeskEvent) => void): TemplateResult {
  if (!state.stopped) {
    return html`<button type="button" class="appbar__item appbar__stop" title="Stop every agent turn and start no new threads" @click=${() => send({ type: "factory.stop" })}>Stop all</button>`;
  }
  return html`<span class="error appbar__stopped" role="status">Factory stopped: ${state.stopped}</span>
    <button type="button" class="appbar__item" @click=${() => send({ type: "factory.resume" })}>Resume</button>`;
}
