// The taskbar at the bottom of the window: the Desktop button first, then a button per open page, then a light that says
// whether the Wizard is connected to its server. Drag a page button onto another to move it there, or focus it and press
// Alt+Left or Alt+Right. Desktop always stays first and can't be moved. The Workbench button flashes while something waits for you.
import { html, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { icon, link, PAGES, type Nav } from "./desktop.ts";

const logo = new URL("../../brand/logo/twin-stacks.svg", import.meta.url).href;
const DRAG = "application/x-wizard-page";

export interface Bar {
  open: (id: string) => void;
  move: (id: string, to: number) => Promise<unknown>;
}

export function arrowMove(key: string, alt: boolean, index: number): number | undefined {
  if (!alt) return undefined;
  return key === "ArrowLeft" ? index - 1 : key === "ArrowRight" ? index + 1 : undefined;
}

export function taskbar(nav: Nav, bar: Bar, wait = false, connected = true): TemplateResult {
  const status = link(connected);
  const onKey = (e: KeyboardEvent, id: string, index: number) => {
    const to = arrowMove(e.key, e.altKey, index);
    if (to === undefined) return;
    e.preventDefault();
    const nav = (e.currentTarget as HTMLElement).closest("nav");
    void bar.move(id, to).then(() => nav?.querySelector<HTMLElement>(`[data-page="${id}"]`)?.focus());
  };
  const onDrop = (e: DragEvent, index: number) => {
    const id = e.dataTransfer?.getData(DRAG);
    (e.currentTarget as HTMLElement).classList.remove("taskbar__item--over");
    if (!id) return;
    e.preventDefault();
    void bar.move(id, index);
  };
  const over = (e: DragEvent, on: boolean) => {
    if (!e.dataTransfer?.types.includes(DRAG)) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).classList.toggle("taskbar__item--over", on);
  };
  const pages = nav.open.map((id) => PAGES.find((p) => p.id === id)).filter((p) => p !== undefined);
  return html`<nav class="taskbar" aria-label="Taskbar">
    <button type="button" class="taskbar__item" data-page="desktop" aria-pressed=${nav.current === "desktop"} @click=${() => bar.open("desktop")}>
      <img src=${logo} width="16" height="16" alt="" />Desktop</button>
    ${repeat(pages, (p) => p.id, (p, index) => html`<button type="button" draggable="true" data-page=${p.id}
      class="taskbar__item ${wait && p.id === "workbench" ? "taskbar__item--wait" : ""}" aria-pressed=${nav.current === p.id}
      @click=${() => bar.open(p.id)} @keydown=${(e: KeyboardEvent) => onKey(e, p.id, index)}
      @dragstart=${(e: DragEvent) => e.dataTransfer?.setData(DRAG, p.id)}
      @dragover=${(e: DragEvent) => over(e, true)} @dragleave=${(e: DragEvent) => over(e, false)}
      @drop=${(e: DragEvent) => onDrop(e, index)}>${icon(p.icon, 16)}${p.name}</button>`)}
    <span class=${status.cls} role="status"><span class="led" aria-hidden="true"></span>${status.text}</span>
  </nav>`;
}
