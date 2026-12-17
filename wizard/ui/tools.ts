// Tool list pieces shared by the setup bar (app.ts) and the setup page: a missing tool with its Install button (winget, Windows only), or
// the button its install names (Sign in to GitHub), or a link to its download page, and the npx cache repair. Repair sits in a details
// box, so it takes a second click to delete the cache.
// The cache counts as broken when an agent's start error points into it (npm-cache/_npx) or names an npm cache error.
import { html, type TemplateResult } from "lit";
import type { AgentStatusView, DeskEvent, SetupItemView } from "./types.ts";

export function npxBroken(agents: AgentStatusView[] | undefined): boolean {
  return (agents ?? []).some((a) => !!a.error && /_npx|npm-cache|ENOTEMPTY|EINTEGRITY/i.test(a.error));
}

export function setupItem(item: SetupItemView, send: (e: DeskEvent) => void): TemplateResult {
  const install = () => send({ type: "setup.install", data: { name: item.name } });
  const action = item.install
    ? html`<button class="button" type="button" @click=${install}>${typeof item.install === "string" ? item.install : `Install ${item.name}`}</button>`
    : item.page
      ? html`<a href=${item.page} target="_blank" rel="noreferrer">Get ${item.name}</a>`
      : "";
  return html`<li><b>${item.name}:</b> ${item.fix} ${action}</li>`;
}

export function repairItem(send: (e: DeskEvent) => void): TemplateResult {
  const repair = () => {
    send({ type: "setup.repair" });
    send({ type: "agents.get" });
  };
  return html`<li><b>npx cache:</b> an agent could not start because its npx download is broken.
    <details class="repair"><summary>Repair</summary>
      <p>This deletes the npx cache folder. Agents download their package again the next time they start.</p>
      <button class="button" type="button" @click=${repair}>Delete the npx cache</button>
    </details></li>`;
}
