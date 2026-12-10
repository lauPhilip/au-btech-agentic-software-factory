// Factory views in the Wizard: a thread's proposal to approve or reject (the human gate before building), the autonomy map, and the
// connectors with what each tool may do. Markdown is shown as plain blocks, lists and tables, never as HTML.
import { html, nothing, type TemplateResult } from "lit";
import { store } from "./app.ts";
import type { ConversationView, FactoryView } from "./types.ts";

export function markdown(text: string): TemplateResult {
  const blocks: TemplateResult[] = [];
  let list: string[] = [];
  let table: string[][] = [];
  const flush = () => {
    if (list.length) blocks.push(html`<ul>${list.map((l) => html`<li>${l}</li>`)}</ul>`);
    if (table.length) {
      const [head, ...rows] = table;
      blocks.push(html`<table class="grid"><thead><tr>${head.map((c) => html`<th>${c}</th>`)}</tr></thead>
        <tbody>${rows.map((r) => html`<tr>${r.map((c) => html`<td>${c}</td>`)}</tr>`)}</tbody></table>`);
    }
    list = [];
    table = [];
  };
  for (const line of text.split("\n")) {
    const heading = /^(#{1,3}) (.*)$/.exec(line);
    const item = /^\s*(?:[-*]|\d+\.) (.*)$/.exec(line);
    if (/^\|[\s-|]+\|$/.test(line)) continue;
    if (line.startsWith("|")) {
      if (list.length) flush();
      table.push(line.split("|").slice(1, -1).map((c) => c.trim()));
    } else if (item) {
      if (table.length) flush();
      list.push(item[1].replace(/\*\*/g, ""));
    } else {
      flush();
      if (heading) blocks.push(heading[1].length === 1 ? html`<h3>${heading[2]}</h3>` : html`<h4>${heading[2]}</h4>`);
      else if (line.trim()) blocks.push(html`<p>${line}</p>`);
    }
  }
  flush();
  return html`<div class="document">${blocks}</div>`;
}

export function proposal(t: ConversationView, note: { value: string }): TemplateResult {
  const p = t.proposals?.[0];
  if (!p) return html`<p>No proposal yet. The agent writes one in specs/&lt;change&gt;/proposal.md before it builds.</p>`;
  const busy = t.state === "working" || t.state === "waiting";
  const decide = (status: string) => store.send({ type: "proposal.decide", session: t.id, data: { path: p.path, status, note: note.value } });
  return html`<p class="label">${p.path} · <span class="badge">${p.status}</span></p>
    ${markdown(p.text)}
    <div class="composer">
      <input class="field" aria-label="Note" placeholder="Note (optional)" @input=${(e: Event) => (note.value = (e.target as HTMLInputElement).value)} />
      <button class="button" type="button" ?disabled=${busy || p.status === "approved"} @click=${() => decide("approved")}>Approve</button>
      <button class="button" type="button" ?disabled=${busy || p.status === "rejected"} @click=${() => decide("rejected")}>Reject</button>
    </div>`;
}

export function autonomy(factory?: FactoryView): TemplateResult {
  const map = factory?.autonomy;
  if (!map) return html`<p>No factory/autonomy.yaml in this repo.</p>`;
  return html`<div class="document">
    <p class="label">Default level ${map.default_level}. 0 autocomplete, 1 intern, 2 junior, 3 developer, 4 team, 5 dark factory.</p>
    <table class="grid"><thead><tr><th>Zone</th><th>Paths</th><th>Level</th></tr></thead>
      <tbody>${map.zones.map((z) => html`<tr><td>${z.name}${z.legacy ? " (legacy)" : ""}</td><td>${z.paths.join(", ")}</td>
        <td><span class="meter" aria-label="level ${z.level} of 5">${"■".repeat(z.level)}${"□".repeat(5 - z.level)}</span></td></tr>`)}</tbody>
    </table></div>`;
}

const CLASS = { read: "allowed", write: "asks", irreversible: "always asks", deny: "denied" } as const;

export function connectors(factory?: FactoryView): TemplateResult {
  const list = factory?.connectors ?? [];
  return html`<div class="document">
    ${list.length === 0 ? html`<p>No connectors in integrations/.</p>` : nothing}
    ${list.map((c) => html`<section class="connector">
      <h3>${c.name} <span class="badge">${c.environment}</span> ${c.added ? html`<span class="ok">added</span>` : html`<span class="warn">not added</span>`}</h3>
      <p class="label">${c.description}</p>
      <table class="grid"><tbody>${(Object.keys(CLASS) as (keyof typeof CLASS)[]).map((k) => html`<tr><th>${CLASS[k]}</th><td>${c.tools[k]?.join(", ") || "none"}</td></tr>`)}</tbody></table>
    </section>`)}
  </div>`;
}
