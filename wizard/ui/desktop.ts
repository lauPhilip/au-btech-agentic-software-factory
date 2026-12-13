// Desktop home page and taskbar: one pixel icon per page, a taskbar at the bottom that lists the open pages, and the keys to move
// between them (arrows move between icons, Escape goes back to the Desktop, Ctrl+1 to Ctrl+9 open a page).
// The Wizard opens on the page in the address hash if there is one (the feature tests use it), else on the last page used, else on the Desktop.
// The current page and the open pages are kept in local storage on this computer. The Workbench button flashes while something waits for you.
// A light at the right end of the taskbar says whether the Wizard is connected to its server.
import { html, type TemplateResult } from "lit";

const icons = new URL("../../brand/icons.svg", import.meta.url).href;
const logo = new URL("../../brand/logo/twin-stacks.svg", import.meta.url).href;
const KEY = "wizard.pages";

export interface Page {
  id: string;
  name: string;
  icon: string;
}

export const PAGES: Page[] = [
  { id: "workbench", name: "Workbench", icon: "chat" },
  { id: "project", name: "Project", icon: "folder" },
  { id: "night", name: "Night", icon: "play" },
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

export function pageKey(key: string, ctrl: boolean, typing: boolean): string | undefined {
  if (ctrl && /^[1-9]$/.test(key)) return PAGES[Number(key) - 1]?.id;
  if (key === "Escape" && !ctrl && !typing) return "desktop";
  return undefined;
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

const icon = (name: string, size: number) => html`<svg width=${size} height=${size} aria-hidden="true"><use href="${icons}#fds-${name}"></use></svg>`;

function onIconKey(e: KeyboardEvent): void {
  const buttons = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>("button")];
  const index = buttons.indexOf(e.target as HTMLButtonElement);
  if (index < 0) return;
  const columns = Math.max(1, Math.round((e.currentTarget as HTMLElement).clientWidth / (buttons[0].offsetWidth || 1)));
  const next = gridMove(index, buttons.length, columns, e.key);
  if (next === index) return;
  e.preventDefault();
  buttons[next].focus();
}

export function homeView(open: (id: string) => void, today: TemplateResult): TemplateResult {
  const button = (name: string, glyph: string, click: () => void) =>
    html`<button type="button" class="home__icon" @click=${click}>${icon(glyph, 32)}<span>${name}</span></button>`;
  return html`<main class="home" aria-label="Desktop">
    <div class="home__icons" role="group" aria-label="Pages" @keydown=${onIconKey}>
      ${PAGES.map((p) => button(p.name, p.icon, () => open(p.id)))}
    </div>
    ${today}
  </main>`;
}

export function link(connected: boolean): { cls: string; text: string } {
  return connected ? { cls: "taskbar__link", text: "Connected" } : { cls: "taskbar__link taskbar__link--lost", text: "Reconnecting" };
}

export function taskbar(nav: Nav, open: (id: string) => void, wait = false, connected = true): TemplateResult {
  const status = link(connected);
  const item = (id: string, name: string, glyph: TemplateResult) => html`<button type="button" class="taskbar__item ${wait && id === "workbench" ? "taskbar__item--wait" : ""}" aria-pressed=${nav.current === id}
    @click=${() => open(id)}>${glyph}${name}</button>`;
  return html`<nav class="taskbar" aria-label="Taskbar">
    ${item("desktop", "Desktop", html`<img src=${logo} width="16" height="16" alt="" />`)}
    ${nav.open.map((id) => PAGES.find((p) => p.id === id)).filter((p) => p !== undefined).map((p) => item(p.id, p.name, icon(p.icon, 16)))}
    <span class=${status.cls} role="status"><span class="led" aria-hidden="true"></span>${status.text}</span>
  </nav>`;
}
