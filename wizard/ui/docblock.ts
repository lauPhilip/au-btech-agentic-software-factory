// Docs-style blocks for the Settings and Help pages: keys as key caps (Ctrl, then 1) next to what they do in the normal UI font,
// and commands or config lines in a code block with a Copy button that puts the text on the clipboard.
import { html, type TemplateResult } from "lit";

export type KeyPart = string[] | string;

export function keyParts(key: string): KeyPart[] {
  return key.split(" ").map((word) => (word === "to" || word === "and" ? word : word.split(/\+(?=.)/)));
}

const keyCaps = (key: string) =>
  keyParts(key).map((part) => (typeof part === "string" ? html` <span>${part}</span> ` : html`<span class="keycap">${part.map((k) => html`<kbd>${k}</kbd>`)}</span>`));

export function keyTable(keys: string[][]): TemplateResult {
  return html`<table class="keytable"><tbody>${keys.map(([key, what]) => html`<tr><th scope="row">${keyCaps(key)}</th><td>${what}</td></tr>`)}</tbody></table>`;
}

async function copy(e: Event, text: string): Promise<void> {
  const button = e.currentTarget as HTMLButtonElement;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = "Copied";
  } catch {
    button.textContent = "Copy failed";
  }
  setTimeout(() => (button.textContent = "Copy"), 1500);
}

export function codeBlock(text: string, label: string): TemplateResult {
  return html`<div class="codeblock">
    <pre aria-label=${label}><code>${text}</code></pre>
    <button type="button" class="button" aria-label="Copy ${label}" @click=${(e: Event) => void copy(e, text)}>Copy</button>
  </div>`;
}
