// The Rules page: the autonomy map with each zone's mode (manual, auto or closed) and what agents may do there, plus the sensitive commands.
// It lives apart from factory.ts, which imports app.ts, so pages.ts can show it without an import cycle.
import { html, type TemplateResult } from "lit";
import type { FactoryView } from "./types.ts";
import { allowed, modeOf } from "./approve.ts";

export function autonomy(factory?: FactoryView): TemplateResult {
  const map = factory?.autonomy;
  if (!map) return html`<p>No factory/autonomy.yaml in this repo.</p>`;
  const fallback = modeOf({ mode: map.default_mode, level: map.default_level });
  const sensitive = map.sensitive_commands ?? [];
  return html`<div class="document">
    <p class="label">Files in no zone are ${fallback}. When a change touches several zones, manual wins. Change modes in factory/autonomy.yaml through a pull request.</p>
    <table class="grid"><thead><tr><th>Zone</th><th>Mode</th><th>Agents may</th></tr></thead>
      <tbody>${map.zones.map((z) => html`<tr><td>${z.name}${z.legacy ? " (legacy)" : ""}<div class="label">${z.paths.join(", ")}</div></td>
        <td><b>${modeOf(z)}</b></td>
        <td>${allowed(modeOf(z))}</td></tr>`)}</tbody>
    </table>
    ${sensitive.length > 0 ? html`<p>Sensitive commands always ask, in every zone: ${sensitive.map((c) => html`<code>${c.trim()}</code> `)}</p>` : ""}
  </div>`;
}
