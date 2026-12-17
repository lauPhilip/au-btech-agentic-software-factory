// Update notice: when the main process finds a newer release (server/updates.ts), an "Update x.y.z" button shows on the taskbar. It opens a
// small window with what changed, Later and Skip this version. Later hides the button until the Wizard starts again; Skip hides it until a
// version after that one. Where the Wizard can install (server/install.ts), Update now downloads it, the button shows the progress, and
// Restart to update installs it (asking first while agents work). Elsewhere (Mac, Store) Download opens the release page. Nothing installs without a click.
// aboutLine and updateSettings give the same facts to the About window and the Settings page, with the switch that turns checks on or off.
import { html, nothing, type TemplateResult } from "lit";
import { wrapTab } from "./about.ts";
import { loader } from "./loader.ts";
import type { DeskEvent, InstallView, UpdateView } from "./types.ts";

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

export function buttonText(version: string, install?: InstallView): string {
  if (install?.version !== version) return `Update ${version}`;
  if (install.phase === "downloading") return `Downloading ${install.percent ?? 0}%`;
  if (install.phase === "ready") return "Restart to update";
  return `Update ${version}`;
}

export function updateButton(
  view: UpdateView | undefined,
  later: string | undefined,
  open: () => unknown,
  install?: InstallView,
): TemplateResult | typeof nothing {
  const ready = install?.phase === "ready" && install.version === view?.latest?.version;
  const latest = ready ? view?.latest : notice(view, later);
  if (!latest) return nothing;
  return html`<button type="button" class="taskbar__item taskbar__item--update" aria-haspopup="dialog" @click=${open}>${buttonText(latest.version, install)}</button>`;
}

function installButtons(latest: Latest, install: InstallView, send: (e: DeskEvent) => void): TemplateResult {
  const mine = install.version === latest.version ? install : { ...install, phase: "idle" as const };
  if (mine.phase === "downloading") return html`<span class="update__progress" role="status">Downloading ${mine.percent ?? 0}%</span>`;
  if (mine.phase === "ready" && mine.busy)
    return html`<span class="update__busy" role="status">Agents are working. Restarting stops them.</span>
      <button class="button" type="button" @click=${() => send({ type: "install.restart", data: { force: true } })}>Restart anyway</button>`;
  if (mine.phase === "ready") return html`<button class="button" type="button" @click=${() => send({ type: "install.restart" })}>Restart to update</button>`;
  return html`<button class="button" type="button" @click=${() => send({ type: "install.start" })}>${mine.phase === "error" ? "Try again" : "Update now"}</button>`;
}

function downloadLink(latest: Latest, close: () => unknown): TemplateResult {
  return html`<a class="button" href=${latest.url} target="_blank" rel="noreferrer" @click=${() => close()}>Download</a>`;
}

function updateNote(install: InstallView | undefined, version: string): string {
  if (!install?.can) return "Download opens the release page in your browser. Run the new setup file to update.";
  if (install.version === version && install.phase === "error") return install.error ?? "The download failed.";
  if (install.version === version && install.phase === "ready") return "Ready. The Wizard restarts with the new version, or updates when you quit.";
  return "Update now downloads it and checks the file. Nothing installs until you restart.";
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
  install?: InstallView,
): TemplateResult | typeof nothing {
  const latest = install?.phase === "ready" && install.version === view?.latest?.version ? view?.latest : notice(view, later);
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
          ${install?.can ? installButtons(latest, install, send) : downloadLink(latest, close)}
          <button class="button" type="button" @click=${() => close(latest.version)}>Later</button>
          <button class="button" type="button" @click=${skip}>Skip this version</button>
        </p>
        <p class="about__note">${updateNote(install, latest.version)}</p>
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
    <p>${aboutText(view) || loader("Checking for updates")} The Wizard asks GitHub once a day and installs only when you click Update now.</p>`;
}
