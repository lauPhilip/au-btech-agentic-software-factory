// Read-only terminal for a thread: replays the commands its agent ran and their output with xterm.js. People get no shell here, because
// a shell would bypass the autonomy rules.
import { LitElement } from "lit";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import type { Item } from "./types.ts";

export function terminalText(items: Item[]): string {
  const lines: string[] = [];
  for (const item of items) {
    if (item.kind !== "tool" || item.tool !== "execute") continue;
    lines.push(`\x1b[1m$ ${item.title}\x1b[0m`, ...item.output.split("\n").filter(Boolean), `[${item.status}]`, "");
  }
  return lines.join("\r\n");
}

export class TerminalView extends LitElement {
  static properties = { items: { attribute: false } };
  items: Item[] = [];
  private term?: Terminal;
  private observer?: ResizeObserver;

  protected createRenderRoot(): HTMLElement {
    return this;
  }

  firstUpdated(): void {
    const host = document.createElement("div");
    host.className = "terminal__screen";
    this.append(host);
    this.term = new Terminal({ disableStdin: true, convertEol: true, fontFamily: "VT323, monospace", fontSize: 18, theme: { background: "#1B2A1E", foreground: "#D9E8A8", cursor: "#1B2A1E" } });
    const fit = new FitAddon();
    this.term.loadAddon(fit);
    this.term.open(host);
    fit.fit();
    this.observer = new ResizeObserver(() => fit.fit());
    this.observer.observe(host);
  }

  updated(): void {
    this.term?.reset();
    this.term?.write(terminalText(this.items) || "No commands yet. Commands the agent runs show here.");
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.observer?.disconnect();
    this.term?.dispose();
  }
}

customElements.define("wizard-terminal", TerminalView);
