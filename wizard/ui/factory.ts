// Factory views in the Wizard: a thread's proposal to approve or reject (the human gate before building), and the autonomy map with level names
// and what agents may do in each zone.
// Markdown (agent messages and proposals) is rendered from markdown.ts as code blocks, lists, tables and text, never as HTML.
import { html, type TemplateResult } from "lit";
import { store } from "./app.ts";
import { inline, parse, type Block } from "./markdown.ts";
import type { ConversationView, FactoryView } from "./types.ts";
import { allowed, LEVELS } from "./approve.ts";

function spans(text: string): TemplateResult[] {
  return inline(text).map((s) =>
    s.kind === "code" ? html`<code>${s.text}</code>`
    : s.kind === "strong" ? html`<strong>${s.text}</strong>`
    : s.kind === "em" ? html`<em>${s.text}</em>`
    : s.kind === "link" ? html`<a href=${s.href} target="_blank" rel="noreferrer">${s.text}</a>`
    : html`${s.text}`);
}

function block(b: Block): TemplateResult {
  switch (b.kind) {
    case "code":
      return html`<pre class="code"><code>${b.text}</code></pre>`;
    case "heading":
      return b.level === 1 ? html`<h3>${spans(b.text)}</h3>` : html`<h4>${spans(b.text)}</h4>`;
    case "list":
      return b.ordered ? html`<ol>${b.items.map((i) => html`<li>${spans(i)}</li>`)}</ol>` : html`<ul>${b.items.map((i) => html`<li>${spans(i)}</li>`)}</ul>`;
    case "table": {
      const [head, ...rows] = b.rows;
      return html`<table class="grid"><thead><tr>${head.map((c) => html`<th>${spans(c)}</th>`)}</tr></thead>
        <tbody>${rows.map((r) => html`<tr>${r.map((c) => html`<td>${spans(c)}</td>`)}</tr>`)}</tbody></table>`;
    }
    case "quote":
      return html`<blockquote>${spans(b.text)}</blockquote>`;
    case "para":
      return html`<p>${spans(b.text)}</p>`;
  }
}

export function markdown(text: string, cls = "document"): TemplateResult {
  return html`<div class=${cls}>${parse(text).map(block)}</div>`;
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
  const name = (level: number) => `${level} ${LEVELS[level] ?? ""}`;
  return html`<div class="document">
    <p class="label">Default level ${map.default_level}. That is ${LEVELS[map.default_level] ?? "unknown"}. The strictest zone a change touches wins. Change levels in factory/autonomy.yaml through a pull request.</p>
    <table class="grid"><thead><tr><th>Zone</th><th>Level</th><th>Agents may</th></tr></thead>
      <tbody>${map.zones.map((z) => html`<tr><td>${z.name}${z.legacy ? " (legacy)" : ""}<div class="label">${z.paths.join(", ")}</div></td>
        <td><span class="meter" role="img" aria-label="level ${z.level} of 5">${"■".repeat(z.level)}${"□".repeat(5 - z.level)}</span> ${name(z.level)}</td>
        <td>${allowed(z.level)}</td></tr>`)}</tbody>
    </table></div>`;
}
