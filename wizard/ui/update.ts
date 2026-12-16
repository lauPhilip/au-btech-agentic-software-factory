// Update notice: when the main process finds a newer release (server/updates.ts), an "Update x.y.z" button shows on the taskbar. It opens a
// small window with what changed, Download (opens the release page in the browser), Later and Skip this version. Later hides the button until
// the Wizard starts again; Skip hides it until a version after that one. The Wizard never installs anything by itself.
// aboutLine and updateSettings give the same facts to the About window and the Settings page, with the switch that turns checks on or off.
import { html, nothing, type TemplateResult } from "lit";
import { wrapTab } from "./about.ts";
import { loader } from "./loader.ts";
import type { DeskEvent, UpdateView } from "./types.ts";

type Latest = NonNullable<UpdateView["latest"]>;

export function notice(view: UpdateView | undefined, later?: string): Latest | undefined {
  const latest = view?.on ? view.latest : undefined;
  return latest && latest.version !== view?.skipped && latest.version !== later ? latest : undefined;
}

export function aboutText(view: UpdateView | undefined): string {
  if (!view) return "";
  if (!view.allowed) return view.why ?? "";
  if (!view.on) return "Update checks are off. Turn them on in Settings.";
  if (view.latest) return `Version ${view.latest.version} is out.`;
  return "You have the latest version.";
}

export function updateButton(view: UpdateView | undefined, later: string | undefined, open: () => unknown): TemplateResult | typeof nothing {
  const latest = notice(view, later);
  if (!latest) return nothing;
  return html`<button type="button" class="taskbar__item taskbar__item--update" aria-haspopup="dialog" @click=${open}>Update ${latest.version}</button>`;
}

function keep(event: KeyboardEvent, close: () => unknown): void {
  if (event.key === "Escape") return void close();
  if (event.key !== "Tab") return;
  const items = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("a[href], button")];
  const next = wrapTab(items.indexOf(document.activeElement as HTMLElement), items.length, event.shiftKey);
  if (next === undefined) return;
  event.preventDefault();
  items[next].focus();
}

export function updateWindow(
  view: UpdateView | undefined,
  later: string | undefined,
  close: (later?: string) => unknown,
  send: (e: DeskEvent) => void,
): TemplateResult | typeof nothing {
  const latest = notice(view, later);
  if (!view || !latest) return nothing;
  const title = `Factory Wizard ${latest.version} is out`;
  const skip = () => (send({ type: "update.skip", data: { version: latest.version } }), close());
  return html`<div class="about update" role="dialog" aria-modal="true" aria-label=${title} @keydown=${(e: KeyboardEvent) => keep(e, close)}>
    <section class="window">
      <header class="window__title"><h2>${title}</h2></header>
      <div class="window__body">
        <p>You have ${view.current}.${latest.notes.length ? " What changed:" : ""}</p>
        ${latest.notes.length ? html`<ul class="about__links">${latest.notes.map((note) => html`<li>${note}</li>`)}</ul>` : nothing}
        <p class="update__buttons">
          <a class="button" href=${latest.url} target="_blank" rel="noreferrer" @click=${() => close()}>Download</a>
          <button class="button" type="button" @click=${() => close(latest.version)}>Later</button>
          <button class="button" type="button" @click=${skip}>Skip this version</button>
        </p>
        <p class="about__note">Download opens the release page in your browser. Run the new setup file to update.</p>
      </div>
    </section>
  </div>`;
}

export function aboutLine(view: UpdateView | undefined): TemplateResult | typeof nothing {
  const text = aboutText(view);
  if (!text) return nothing;
  const url = view?.on ? view.latest?.url : undefined;
  return html`<p class="update__about">${text}${url ? html` <a href=${url} target="_blank" rel="noreferrer">Download</a>` : nothing}</p>`;
}

export function updateSettings(view: UpdateView | undefined, send: (e: DeskEvent) => void): TemplateResult {
  const set = (e: Event) => send({ type: "update.set", data: { on: (e.target as HTMLInputElement).checked } });
  return html`<h3>Updates</h3>
    <p><label><input type="checkbox" ?checked=${view?.on ?? false} ?disabled=${!view?.allowed} @change=${set} />
      Tell me when a new version is out</label></p>
    <p>${aboutText(view) || loader("Checking for updates")} The Wizard asks GitHub once a day and never installs anything by itself.</p>`;
}
