// Terminal tab text for a thread: the commands its agent ran, each with its output and final status, as ANSI text for xterm.js.
import type { Item } from "./types.ts";

export function terminalText(items: Item[]): string {
  const lines: string[] = [];
  for (const item of items) {
    if (item.kind !== "tool" || item.tool !== "execute") continue;
    lines.push(`\x1b[1m$ ${item.title}\x1b[0m`, ...item.output.split("\n").filter(Boolean), `[${item.status}]`, "");
  }
  return lines.join("\r\n");
}
