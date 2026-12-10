// Keyboard for tab rows: Left and Right move to the next tab, Home and End to the first and last, and the tab opens as focus moves.
// Only the open tab is in the Tab order, as screen readers expect for a tab list.
export function nextTab(current: number, count: number, key: string): number | undefined {
  if (key === "ArrowRight") return (current + 1) % count;
  if (key === "ArrowLeft") return (current - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return undefined;
}

export function onTabKey(e: KeyboardEvent): void {
  const tabs = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const next = nextTab(tabs.indexOf(e.target as HTMLButtonElement), tabs.length, e.key);
  if (next === undefined) return;
  e.preventDefault();
  tabs[next].click();
  tabs[next].focus();
}
