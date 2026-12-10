// Plain font setting: pixel fonts suit titles but tire the eyes in long text, so a person can switch all text to the system font.
// The choice stays on this machine, in local storage, and applies as a class on the page root.
const KEY = "wizard.font";

export type Font = "pixel" | "plain";

export function readFont(storage?: Pick<Storage, "getItem">): Font {
  return storage?.getItem(KEY) === "plain" ? "plain" : "pixel";
}

export function toggleFont(current: Font, storage?: Pick<Storage, "setItem">, root?: { classList: DOMTokenList }): Font {
  const next: Font = current === "plain" ? "pixel" : "plain";
  storage?.setItem(KEY, next);
  root?.classList.toggle("font-plain", next === "plain");
  return next;
}
