// The Desktop home page: one pixel icon per page in a grid, and the Today window. Arrow keys move between icons, Enter opens one.
// You can arrange the icons like the taskbar: drag one onto another to move it there, press Alt with an arrow key, or right-click it
// (or press the Menu key or Shift+F10) for Move left and Move right. The order is saved on this computer, and Ctrl+1 to Ctrl+9 follow it.
import { html, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { gridMove, icon, PAGES } from "./desktop.ts";
import { focusFirst, popMenu } from "./popmenu.ts";

const DRAG = "application/x-wizard-icon";

export interface IconMenu {
  id: string;
  x: number;
  y: number;
}

export interface Desk {
  order: string[];
  open: (id: string) => void;
  move: (id: string, to: number) => Promise<unknown>;
  menu?: IconMenu;
  showMenu: (menu?: IconMenu) => Promise<unknown>;
}

const focusIcon = (id: string) => document.querySelector<HTMLElement>(`.home__icon[data-page="${id}"]`)?.focus();

function columnsOf(grid: HTMLElement): number {
  const first = grid.querySelector<HTMLElement>("button");
  return Math.max(1, Math.round(grid.clientWidth / (first?.offsetWidth || 1)));
}

function menuView(desk: Desk, menu: IconMenu): TemplateResult {
  const index = desk.order.indexOf(menu.id);
  const name = PAGES.find((p) => p.id === menu.id)?.name ?? menu.id;
  return popMenu({
    label: `${name} icon menu`,
    style: `left: ${menu.x}px; top: ${menu.y}px`,
    close: () => desk.showMenu(),
    back: (to = menu.id) => focusIcon(to),
    items: [
      { text: "Move left", off: index <= 0, act: () => desk.move(menu.id, index - 1) },
      { text: "Move right", off: index >= desk.order.length - 1, act: () => desk.move(menu.id, index + 1) },
    ],
  });
}

export function homeView(desk: Desk, today: TemplateResult): TemplateResult {
  const openMenu = (id: string, x: number, y: number) =>
    void desk.showMenu({ id, x: Math.max(0, Math.min(x, innerWidth - 220)), y: Math.max(0, Math.min(y, innerHeight - 100)) }).then(focusFirst);
  const onKey = (e: KeyboardEvent) => {
    const grid = e.currentTarget as HTMLElement;
    const target = e.target as HTMLElement;
    const index = desk.order.indexOf(target.dataset.page ?? "");
    if (index < 0) return;
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault();
      const box = target.getBoundingClientRect();
      return openMenu(desk.order[index], box.left, box.bottom);
    }
    const next = gridMove(index, desk.order.length, columnsOf(grid), e.key);
    if (next === index) return;
    e.preventDefault();
    if (!e.altKey) return grid.querySelectorAll<HTMLElement>("button")[next]?.focus();
    const id = desk.order[index];
    void desk.move(id, next).then(() => focusIcon(id));
  };
  const onDrop = (e: DragEvent, index: number) => {
    const id = e.dataTransfer?.getData(DRAG);
    (e.currentTarget as HTMLElement).classList.remove("home__icon--over");
    if (!id) return;
    e.preventDefault();
    void desk.move(id, index);
  };
  const over = (e: DragEvent, on: boolean) => {
    if (!e.dataTransfer?.types.includes(DRAG)) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).classList.toggle("home__icon--over", on);
  };
  const pages = desk.order.map((id) => PAGES.find((p) => p.id === id)).filter((p) => p !== undefined);
  return html`<main class="home" aria-label="Desktop">
    <div class="home__icons" role="group" aria-label="Pages" @keydown=${onKey}>
      ${repeat(pages, (p) => p.id, (p, index) => html`<button type="button" class="home__icon" draggable="true" data-page=${p.id} aria-haspopup="menu"
        @click=${() => desk.open(p.id)} @contextmenu=${(e: MouseEvent) => (e.preventDefault(), openMenu(p.id, e.clientX, e.clientY))}
        @dragstart=${(e: DragEvent) => e.dataTransfer?.setData(DRAG, p.id)}
        @dragover=${(e: DragEvent) => over(e, true)} @dragleave=${(e: DragEvent) => over(e, false)}
        @drop=${(e: DragEvent) => onDrop(e, index)}>${icon(p.icon, 32)}<span>${p.name}</span></button>`)}
    </div>
    ${today}
    ${desk.menu && desk.order.includes(desk.menu.id) ? menuView(desk, desk.menu) : ""}
  </main>`;
}
