// Findings and the ratchet for `factory health`: turns dead-code tool output (Knip JSON, or "file:line ... 'name'" lines from Vulture and
// dotnet) into findings, drops the reviewed exceptions, and splits the rest into new findings, which fail, and old ones from the baseline,
// which are a cleanup list. The baseline may only shrink: once a finding is fixed it leaves the baseline and cannot come back unnoticed.
// A whole unused file under integrations/ is not a finding: the Wizard runs connector servers from connector.yaml, which Knip cannot see.
import { findingKey, type Finding, type HealthException } from "../checks/health.js";

const KNIP_KINDS = [
  "files",
  "dependencies",
  "devDependencies",
  "optionalPeerDependencies",
  "exports",
  "types",
  "enumMembers",
  "classMembers",
  "namespaceMembers",
];

const names = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.map((v) => String((v as { name?: unknown })?.name ?? "")).filter(Boolean);
  if (value && typeof value === "object") return Object.values(value).flatMap(names);
  return [];
};

const connectorFile = (kind: string, file: string) => kind === "files" && file.startsWith("integrations/");

export function parseKnip(json: string, tool = "knip"): Finding[] {
  const issues = (JSON.parse(json) as { issues?: Record<string, unknown>[] }).issues ?? [];
  return issues.flatMap((issue) =>
    KNIP_KINDS.filter((kind) => !connectorFile(kind, String(issue.file))).flatMap((kind) =>
      names(issue[kind]).map((name) => ({ tool, file: String(issue.file), name })),
    ),
  );
}

export function parseLines(text: string, tool: string): Finding[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const m = /^\s*(.+?)(?::\d+|\(\d+(?:,\d+)?\)):?\s.*?'([^']+)'/.exec(line);
    return m ? [{ tool, file: m[1].replaceAll("\\", "/").replace(/^\.\//, ""), name: m[2] }] : [];
  });
}

export interface Ratchet {
  fresh: Finding[];
  old: Finding[];
  fixed: string[];
  stale: HealthException[];
}

export function ratchet(findings: Finding[], exceptions: HealthException[], baseline: string[] | undefined): Ratchet {
  const kept = new Set(exceptions.map(findingKey));
  const found = new Set(findings.map(findingKey));
  const open = [...new Map(findings.filter((f) => !kept.has(findingKey(f))).map((f) => [findingKey(f), f])).values()];
  const before = new Set(baseline ?? []);
  return {
    fresh: open.filter((f) => !before.has(findingKey(f))),
    old: open.filter((f) => before.has(findingKey(f))),
    fixed: [...before].filter((k) => !open.some((f) => findingKey(f) === k)),
    stale: exceptions.filter((e) => !found.has(findingKey(e))),
  };
}

export function nextBaseline(r: Ratchet, baseline: string[] | undefined): string[] {
  const keys = baseline === undefined ? [...r.fresh, ...r.old].map(findingKey) : r.old.map(findingKey);
  return [...new Set(keys)].sort();
}
