// Health check from rules/code-health.md: reads factory/health/exceptions.yaml, the reviewed list of dead-code and duplicate findings we keep on purpose.
// Each entry names one finding (tool, file, name) with a reason, the evidence, an owner and a review_by date. Wildcards are refused, so an entry cannot hide a whole report.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import type { Violation } from "./commits.js";

const EXCEPTIONS_FILE = "factory/health/exceptions.yaml";

export interface Finding {
  tool: string;
  file: string;
  name: string;
}

export interface HealthException extends Finding {
  reason: string;
  evidence: string;
  owner: string;
  review_by: string;
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const text = (value: unknown) => (value instanceof Date ? value.toISOString().slice(0, 10) : typeof value === "string" ? value.trim() : "");

export const findingKey = (f: Finding) => `${f.tool}:${f.file}:${f.name}`;

export function checkException(entry: Record<string, unknown>, source: string, now = today()): Violation[] {
  const v = (rule: string, detail: string) => ({ sha: source, rule, detail });
  const out: Violation[] = [];
  for (const field of ["tool", "file", "name", "evidence", "owner"]) if (!text(entry[field])) out.push(v("health-field", `add ${field}`));
  for (const field of ["file", "name"])
    if (/[*?]/.test(text(entry[field]))) out.push(v("health-wildcard", `${field} names one finding; wildcards are not allowed`));
  if (text(entry.reason).split(/\s+/).filter(Boolean).length < 4) out.push(v("health-reason", "give a reason of at least 4 words: why this code stays"));
  const date = text(entry.review_by);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) out.push(v("health-review", "add review_by as a date like 2027-06-15"));
  else if (date < now) out.push(v("health-review", `review_by ${date} has passed; look at it again`));
  return out;
}

export function readExceptions(root = "."): { entries: HealthException[]; violations: Violation[] } {
  const path = join(root, EXCEPTIONS_FILE);
  if (!existsSync(path)) return { entries: [], violations: [] };
  let doc: unknown;
  try {
    doc = parse(readFileSync(path, "utf8"));
  } catch (err) {
    return { entries: [], violations: [{ sha: EXCEPTIONS_FILE, rule: "health-yaml", detail: (err as Error).message.split("\n")[0] }] };
  }
  const list = (doc as { exceptions?: unknown } | null)?.exceptions ?? [];
  if (!Array.isArray(list)) return { entries: [], violations: [{ sha: EXCEPTIONS_FILE, rule: "health-yaml", detail: "exceptions is a list" }] };
  const entries = list.map((e) => (e ?? {}) as Record<string, unknown>);
  const seen = new Set<string>();
  const violations = entries.flatMap((e, i) => {
    const source = `${EXCEPTIONS_FILE} #${i + 1}`;
    const key = findingKey({ tool: text(e.tool), file: text(e.file), name: text(e.name) });
    const twice = seen.has(key) ? [{ sha: source, rule: "health-twice", detail: `${key} is listed twice` }] : [];
    seen.add(key);
    return [...checkException(e, source), ...twice];
  });
  const clean = entries.map((e) => ({
    tool: text(e.tool),
    file: text(e.file),
    name: text(e.name),
    reason: text(e.reason),
    evidence: text(e.evidence),
    owner: text(e.owner),
    review_by: text(e.review_by),
  }));
  return { entries: clean, violations };
}

export const readHealthCheck = (root = "."): Violation[] => readExceptions(root).violations;
