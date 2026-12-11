// Accessibility check from axe-core results (https://github.com/dequelabs/axe-core, MPL-2.0): turns one or more axe results into factory
// check lines, failing on violations at or above an impact level (serious by default). Adopters run axe on their own pages, for example
// with `npx @axe-core/cli <url> --save .factory/axe.json`, then `factory a11y .factory/axe.json` as a check step; the Wizard's own feature
// test runs it on the Wizard window. SFF-RFC-0004 lists accessibility as part of design interchange.
import type { Violation } from "./checks/commits.js";

export const IMPACTS = ["minor", "moderate", "serious", "critical"] as const;
export type Impact = (typeof IMPACTS)[number];

interface AxeNode {
  target: unknown[];
}

interface AxeViolation {
  id: string;
  impact?: string | null;
  help?: string;
  nodes: AxeNode[];
}

interface AxeResult {
  url?: string;
  violations?: AxeViolation[];
}

export function a11yViolations(results: AxeResult | AxeResult[], min: Impact = "serious"): Violation[] {
  const floor = IMPACTS.indexOf(min);
  return [results]
    .flat()
    .flatMap((r) =>
      (r.violations ?? [])
        .filter((v) => IMPACTS.indexOf((v.impact ?? "minor") as Impact) >= floor)
        .map((v) => ({
          sha: r.url ?? "page",
          rule: `a11y-${v.id}`,
          detail: `${v.impact} on ${v.nodes.length} element(s), first ${String(v.nodes[0]?.target?.join(" ") ?? "?")}: ${v.help ?? ""}`.trim(),
        })),
    );
}

export function readImpact(value: string | undefined): Impact {
  if (value === undefined) return "serious";
  if (!IMPACTS.includes(value as Impact)) throw new Error(`--min is one of ${IMPACTS.join(", ")}`);
  return value as Impact;
}
