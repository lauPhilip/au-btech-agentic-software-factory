// The Rules page: the autonomy map with level names and what agents may do in each zone.
// It lives apart from factory.ts, which imports app.ts, so pages.ts can show it without an import cycle.
import { html, type TemplateResult } from "lit";
import type { FactoryView } from "./types.ts";
import { allowed, LEVELS } from "./approve.ts";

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
