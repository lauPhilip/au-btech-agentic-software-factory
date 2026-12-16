// A small right-click menu, used by the taskbar and the Desktop icons: a list of commands in a raised box over a clear shade.
// A click outside, or Escape, closes it. Up and Down move between commands. After a command, focus goes back to the button it
// came from, or to the one the command names.
import { html, type TemplateResult } from "lit";

interface MenuItem {
  text: string;
  off?: boolean;
  act: () => unknown;
  focus?: string;
}

export interface Pop {
  label: string;
  style: string;
  items: MenuItem[];
  close: () => Promise<unknown>;
  back: (focus?: string) => void;
}

export function popMenu(pop: Pop): TemplateResult {
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      void pop.close().then(() => pop.back());
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const at = items.indexOf(e.target as HTMLButtonElement) + (e.key === "ArrowDown" ? 1 : -1);
    items[(at + items.length) % items.length]?.focus();
  };
  return html`<div class="popmenu__shade" @click=${() => void pop.close()} @contextmenu=${(e: Event) => (e.preventDefault(), void pop.close())}></div>
    <div class="popmenu" role="menu" aria-label=${pop.label} style=${pop.style} @keydown=${onKey}>
      ${pop.items.map(
        (item) => html`<button type="button" role="menuitem" ?disabled=${item.off}
        @click=${() => void pop.close().then(() => (item.act(), pop.back(item.focus)))}>${item.text}</button>`,
      )}
    </div>`;
}

export function focusFirst(): void {
  document.querySelector<HTMLElement>(".popmenu button:not(:disabled)")?.focus();
}
