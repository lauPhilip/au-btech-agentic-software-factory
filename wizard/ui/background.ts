// Background mode on the Settings page: the switch that keeps jobs, triggers and the night shift running in the tray when the window
// closes, and the switch that starts the Wizard at login with no window. Both are kept on this computer (server/background.ts).
import { html, type TemplateResult } from "lit";
import type { DeskEvent, State } from "./types.ts";

type BackgroundView = NonNullable<State["background"]>;

export function backgroundText(view: BackgroundView | undefined): string {
  if (!view) return "Checking...";
  const close = view.keep
    ? "When you close the window, the Wizard keeps running in the tray while a job or trigger is on. Quit it from the tray icon."
    : "Closing the window quits the Wizard, and jobs and triggers stop.";
  return view.loginAllowed ? close : `${close} ${view.why ?? ""}`.trim();
}

export function backgroundSettings(view: BackgroundView | undefined, send: (e: DeskEvent) => void): TemplateResult {
  const set = (key: "keep" | "login") => (e: Event) => send({ type: "background.set", data: { [key]: (e.target as HTMLInputElement).checked } });
  return html`<h3>When the window closes</h3>
    <p><label><input type="checkbox" ?checked=${view?.keep ?? true} ?disabled=${!view} @change=${set("keep")} />
      Keep jobs and triggers running</label></p>
    <p><label><input type="checkbox" ?checked=${view?.login ?? false} ?disabled=${!view?.loginAllowed} @change=${set("login")} />
      Start at login, with no window</label></p>
    <p>${backgroundText(view)}</p>`;
}
