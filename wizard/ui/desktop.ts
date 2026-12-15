// The pages and where you are: one pixel icon per page, the list of open pages the taskbar shows (taskbar.ts), the order of the
// Desktop icons (home.ts), and the keys to move between pages (Escape goes back to the Desktop, Ctrl+1 to Ctrl+9 open a page by its place on the Desktop).
// The Wizard opens on the page in the address hash if there is one (the feature tests use it), else on the last page used, else on the Desktop.
// The current page, the open pages in taskbar order and the Desktop icon order are kept in local storage on this computer.
// When a page change would drop keyboard focus, it goes to the new page's first window title, or back to the closed page's Desktop icon.
import { html } from "lit";

const icons = new URL("../../brand/icons.svg", import.meta.url).href;
const KEY = "wizard.pages";
const ICONS = "wizard.icons";

export interface Page {
  id: string;
  name: string;
  icon: string;
}

export const PAGES: Page[] = [
  { id: "workbench", name: "Workbench", icon: "chat" },
  { id: "project", name: "Project", icon: "folder" },
  { id: "night", name: "Triggers", icon: "play" },
  { id: "rules", name: "Rules", icon: "table" },
  { id: "store", name: "Store", icon: "plug" },
  { id: "numbers", name: "Numbers", icon: "chart" },
  { id: "deliver", name: "Deliver", icon: "box" },
  { id: "settings", name: "Settings", icon: "gear" },
  { id: "help", name: "Help", icon: "doc" },
];

export interface Nav {
  current: string;
  open: string[];
}

const known = (id: string | undefined): id is string => PAGES.some((p) => p.id === id);

export function startNav(hash: string, saved: string | null): Nav {
  let last: Partial<Nav> = {};
  try {
    last = saved ? (JSON.parse(saved) as Partial<Nav>) : {};
  } catch {
    last = {};
  }
  const open = (Array.isArray(last.open) ? last.open : []).filter(known);
  const first = hash.replace(/^#/, "");
  const current = known(first) ? first : known(last.current) ? last.current : "desktop";
  return { current, open: current === "desktop" || open.includes(current) ? open : [...open, current] };
}

export function go(nav: Nav, id: string): Nav {
  if (!known(id)) return { ...nav, current: "desktop" };
  return { current: id, open: nav.open.includes(id) ? nav.open : [...nav.open, id] };
}

export function close(nav: Nav, id: string): Nav {
  return { current: nav.current === id ? "desktop" : nav.current, open: nav.open.filter((p) => p !== id) };
}

export function moveIn(list: string[], id: string, to: number): string[] {
  if (!list.includes(id)) return list;
  const rest = list.filter((p) => p !== id);
  rest.splice(Math.max(0, Math.min(rest.length, to)), 0, id);
  return rest;
}

export function move(nav: Nav, id: string, to: number): Nav {
  return nav.open.includes(id) ? { ...nav, open: moveIn(nav.open, id, to) } : nav;
}

export function iconOrder(saved: string | null): string[] {
  let list: unknown = [];
  try {
    list = saved ? JSON.parse(saved) : [];
  } catch {
    list = [];
  }
  const kept = (Array.isArray(list) ? list : []).filter((id, i, all): id is string => known(id) && all.indexOf(id) === i);
  return [...kept, ...PAGES.map((p) => p.id).filter((id) => !kept.includes(id))];
}

export function loadIcons(): string[] {
  return iconOrder(globalThis.localStorage?.getItem(ICONS) ?? null);
}

export function saveIcons(order: string[]): void {
  globalThis.localStorage?.setItem(ICONS, JSON.stringify(order));
}

export function pageKey(key: string, ctrl: boolean, typing: boolean, order = PAGES.map((p) => p.id)): string | undefined {
  if (ctrl && /^[1-9]$/.test(key)) return order[Number(key) - 1];
  if (key === "Escape" && !ctrl && !typing) return "desktop";
  return undefined;
}

export function focusAfter(from: string, to: string): string | undefined {
  if (from === to) return undefined;
  return to === "desktop" ? `.home__icon[data-page="${from}"]` : "main h2";
}

export function gridMove(index: number, count: number, columns: number, key: string): number {
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns, Home: -count, End: count }[key];
  return step === undefined ? index : Math.max(0, Math.min(count - 1, index + step));
}

export function loadNav(): Nav {
  const nav = startNav(location.hash, globalThis.localStorage?.getItem(KEY) ?? null);
  if (location.hash) history.replaceState(null, "", location.pathname);
  saveNav(nav);
  return nav;
}

export function saveNav(nav: Nav): void {
  globalThis.localStorage?.setItem(KEY, JSON.stringify(nav));
}

export const icon = (name: string, size: number) => html`<svg width=${size} height=${size} aria-hidden="true"><use href="${icons}#fds-${name}"></use></svg>`;

export function link(connected: boolean): { cls: string; text: string } {
  return connected ? { cls: "taskbar__link", text: "Connected" } : { cls: "taskbar__link taskbar__link--lost", text: "Reconnecting" };
}
