// Decision check: every factory/decisions/NNNN-*.md starts with MADR 4.0 front matter (id, title, status, date, decision-makers) and its
// typed links (supersedes, superseded-by, related) point at decisions that exist and agree with each other, as in SFF-RFC-0005 (MR-ADR).
// A decision whose title is about the default agent or a model names a replay run (.factory/replay/<run>.json) as its evidence.
// decisionIndex builds one record per decision with a hash of the text, written to .factory/decisions.json by `factory decisions`.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import type { Violation } from "./commits.js";

const STATUSES = ["proposed", "accepted", "rejected", "deprecated", "superseded"] as const;
const REQUIRED = ["id", "title", "status", "date", "decision-makers"] as const;
const LINKS = ["supersedes", "superseded-by", "related"] as const;

export interface Decision {
  file: string;
  meta: Record<string, unknown> | null;
  body: string;
}

export function splitDecision(file: string, text: string): Decision {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return { file, meta: null, body: text };
  const meta = parse(m[1]);
  return { file, meta: meta && typeof meta === "object" ? (meta as Record<string, unknown>) : null, body: m[2] };
}

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v == null || v === "" ? [] : [String(v)]);

export function checkDecisions(decisions: Decision[]): Violation[] {
  const out: Violation[] = [];
  const add = (file: string, rule: string, detail: string) => out.push({ sha: file, rule, detail });
  const byId = new Map<string, Decision>();
  for (const d of decisions) {
    if (!d.meta) {
      add(d.file, "decision-front-matter", "start the file with front matter (see specs/templates/decision.md)");
      continue;
    }
    for (const key of REQUIRED) if (d.meta[key] == null || d.meta[key] === "") add(d.file, "decision-front-matter", `missing ${key}`);
    const id = String(d.meta.id ?? "");
    const number = /^(\d{4})-/.exec(d.file.split("/").pop() ?? "")?.[1];
    if (id && number && id !== `ADR-${number}`) add(d.file, "decision-id", `id is ${id}, but the file name says ADR-${number}`);
    if (d.meta.status && !STATUSES.includes(d.meta.status as never)) add(d.file, "decision-status", `status is one of ${STATUSES.join(", ")}`);
    if (d.meta.date && !/^\d{4}-\d{2}-\d{2}$/.test(String(d.meta.date))) add(d.file, "decision-date", "date is YYYY-MM-DD");
    if (/\b(default agent|models?)\b/i.test(String(d.meta.title ?? "")) && !/\.factory\/replay\/\S+\.json/.test(d.body))
      add(d.file, "decision-replay", "a decision on the default agent or model names a replay run (.factory/replay/<run>.json)");
    if (id && byId.has(id)) add(d.file, "decision-id", `${id} is used twice`);
    else if (id) byId.set(id, d);
  }
  for (const d of decisions) {
    if (!d.meta) continue;
    const id = String(d.meta.id ?? "");
    for (const key of LINKS) for (const ref of ids(d.meta[key])) if (!byId.has(ref)) add(d.file, "decision-link", `${key} names ${ref}, which does not exist`);
    for (const ref of ids(d.meta.supersedes)) {
      const old = byId.get(ref)?.meta;
      if (old && (old.status !== "superseded" || !ids(old["superseded-by"]).includes(id))) {
        add(d.file, "decision-link", `${ref} must have status superseded and superseded-by ${id}`);
      }
    }
    if (d.meta.status === "superseded" && ids(d.meta["superseded-by"]).length === 0)
      add(d.file, "decision-link", "a superseded decision names its superseded-by");
  }
  return out;
}

export function readDecisions(dir = "factory/decisions"): Decision[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^\d{4}-.*\.md$/.test(f))
    .sort()
    .map((f) => splitDecision(join(dir, f).replaceAll("\\", "/"), readFileSync(join(dir, f), "utf8")));
}

export function readDecisionChecks(dir = "factory/decisions"): Violation[] {
  return checkDecisions(readDecisions(dir));
}

export function decisionIndex(decisions: Decision[]): object[] {
  return decisions
    .filter((d) => d.meta)
    .map((d) => ({
      ...d.meta,
      date: d.meta?.date == null ? undefined : String(d.meta.date),
      file: d.file,
      body_sha1: createHash("sha1").update(d.body).digest("hex"),
    }));
}
