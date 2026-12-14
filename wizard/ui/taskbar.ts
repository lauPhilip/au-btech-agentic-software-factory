// The taskbar at the bottom of the window: the Desktop button first, then a button per open page, then a light that says
// whether the Wizard is connected to its server. Drag a page button onto another to move it there, or focus it and press
// Alt+Left or Alt+Right. Right-click a page button (or press the Menu key or Shift+F10) for Move left, Move right and Remove
// from taskbar; Delete, a middle-click and the small X that shows while you point at or focus the button remove it too. Removing closes the page, so it comes back when you open it again.
// Desktop always stays first and can't be moved or removed. The Workbench button flashes while something waits for you,
// or the Desktop button when Workbench is not on the taskbar.
import { html, nothing, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { icon, link, PAGES, type Nav } from "./desktop.ts";

const logo = new URL("../../brand/logo/twin-stacks.svg", import.meta.url).href;
const DRAG = "application/x-wizard-page";

export interface Menu {
  id: string;
  x: number;
}

export interface Bar {
  open: (id: string) => void;
  move: (id: string, to: number) => Promise<unknown>;
  remove: (id: string) => void;
  menu?: Menu;
  showMenu: (menu?: Menu) => Promise<unknown>;
}

export function arrowMove(key: string, alt: boolean, index: number): number | undefined {
  if (!alt) return undefined;
  return key === "ArrowLeft" ? index - 1 : key === "ArrowRight" ? index + 1 : undefined;
}

export function waitOn(nav: Nav): string {
  return nav.open.includes("workbench") ? "workbench" : "desktop";
}

const focusPage = (nav: Element | null | undefined, id: string) => nav?.querySelector<HTMLElement>(`[data-page="${id}"]`)?.focus();

function menuView(nav: Nav, bar: Bar, menu: Menu): TemplateResult {
  const index = nav.open.indexOf(menu.id);
  const name = PAGES.find((p) => p.id === menu.id)?.name ?? menu.id;
  const back = (to = menu.id) => focusPage(document.querySelector(".taskbar"), to);
  const item = (text: string, off: boolean, act: () => unknown, to = menu.id) =>
    html`<button type="button" role="menuitem" ?disabled=${off} @click=${() => void bar.showMenu().then(() => (act(), back(to)))}>${text}</button>`;
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      void bar.showMenu().then(() => back());
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const at = items.indexOf(e.target as HTMLButtonElement) + (e.key === "ArrowDown" ? 1 : -1);
    items[(at + items.length) % items.length]?.focus();
  };
  return html`<div class="taskbar__shade" @click=${() => void bar.showMenu()} @contextmenu=${(e: Event) => (e.preventDefault(), void bar.showMenu())}></div>
    <div class="taskbar__menu" role="menu" aria-label="${name} menu" style="left: ${menu.x}px" @keydown=${onKey}>
      ${item("Move left", index <= 0, () => bar.move(menu.id, index - 1))}
      ${item("Move right", index >= nav.open.length - 1, () => bar.move(menu.id, index + 1))}
      ${item("Remove from taskbar", false, () => bar.remove(menu.id), "desktop")}
    </div>`;
}

export function taskbar(nav: Nav, bar: Bar, wait = false, connected = true): TemplateResult {
  const status = link(connected);
  const flash = wait ? waitOn(nav) : "";
  const openMenu = (id: string, x: number) =>
    void bar.showMenu({ id, x: Math.max(0, Math.min(x, innerWidth - 220)) }).then(() => document.querySelector<HTMLElement>(".taskbar__menu button:not(:disabled)")?.focus());
  const onKey = (e: KeyboardEvent, id: string, index: number) => {
    if (e.key === "Delete") return (e.preventDefault(), bar.remove(id), focusPage((e.currentTarget as HTMLElement).closest("nav"), "desktop"));
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) return (e.preventDefault(), openMenu(id, (e.currentTarget as HTMLElement).getBoundingClientRect().left));
    const to = arrowMove(e.key, e.altKey, index);
    if (to === undefined) return;
    e.preventDefault();
    const nav = (e.currentTarget as HTMLElement).closest("nav");
    void bar.move(id, to).then(() => focusPage(nav, id));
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
    <button type="button" class="taskbar__item ${flash === "desktop" ? "taskbar__item--wait" : ""}" data-page="desktop" aria-pressed=${nav.current === "desktop"}
      @click=${() => bar.open("desktop")} @contextmenu=${(e: Event) => e.preventDefault()}>
      <img src=${logo} width="16" height="16" alt="" />Desktop</button>
    ${repeat(pages, (p) => p.id, (p, index) => html`<span class="taskbar__slot"><button type="button" draggable="true" data-page=${p.id} aria-haspopup="menu"
      class="taskbar__item ${flash === p.id ? "taskbar__item--wait" : ""}" aria-pressed=${nav.current === p.id}
      @click=${() => bar.open(p.id)} @keydown=${(e: KeyboardEvent) => onKey(e, p.id, index)}
      @mousedown=${(e: MouseEvent) => e.button === 1 && e.preventDefault()} @auxclick=${(e: MouseEvent) => e.button === 1 && bar.remove(p.id)}
      @contextmenu=${(e: MouseEvent) => (e.preventDefault(), openMenu(p.id, e.clientX))}
      @dragstart=${(e: DragEvent) => e.dataTransfer?.setData(DRAG, p.id)}
      @dragover=${(e: DragEvent) => over(e, true)} @dragleave=${(e: DragEvent) => over(e, false)}
      @drop=${(e: DragEvent) => onDrop(e, index)}>${icon(p.icon, 16)}${p.name}</button>
      <button type="button" class="taskbar__close" tabindex="-1" aria-hidden="true" title="Remove from taskbar"
        @click=${() => bar.remove(p.id)}>${icon("x", 12)}</button></span>`)}
    <span class=${status.cls} role="status"><span class="led" aria-hidden="true"></span>${status.text}</span>
  </nav>
  ${bar.menu && nav.open.includes(bar.menu.id) ? menuView(nav, bar, bar.menu) : nothing}`;
}
