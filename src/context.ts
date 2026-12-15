// Project context for the Factory Wizard lead: the brief (context.md), notes (notes/*.md) and context files (context_files in project.yaml)
// of factory/projects/<name>/, each with its size in bytes. contextProblems gives what breaks the caps (24 KB in all, 8 KB per file),
// and context files that are missing, outside the repo or in a closed zone of factory/autonomy.yaml. The Wizard's Context box shares the caps and kb.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { isAbsolute, join, matchesGlob, normalize } from "node:path";
import { readAutonomyFile } from "./autonomy.js";

export const CONTEXT_CAP = 24 * 1024;
export const FILE_CAP = 8 * 1024;

type ContextKind = "brief" | "note" | "file" | "mine";
export interface ContextItem {
  kind: ContextKind;
  name: string;
  text: string;
  size: number;
}

const item = (kind: ContextKind, name: string, text: string): ContextItem => ({ kind, name, text, size: Buffer.byteLength(text) });

function insideRepo(path: string): boolean {
  const clean = normalize(path);
  return !isAbsolute(path) && !clean.startsWith("..") && !clean.includes("\0");
}

export function readContextItems(repo: string, name: string, files: string[] = []): ContextItem[] {
  const dir = join(repo, "factory/projects", name);
  const brief = join(dir, "context.md");
  const notesDir = join(dir, "notes");
  const notes = existsSync(notesDir)
    ? readdirSync(notesDir)
        .filter((f) => f.endsWith(".md"))
        .sort()
    : [];
  return [
    ...(existsSync(brief) ? [item("brief", "context.md", readFileSync(brief, "utf8"))] : []),
    ...notes.map((f) => item("note", `notes/${f}`, readFileSync(join(notesDir, f), "utf8"))),
    ...files.filter((f) => insideRepo(f) && existsSync(join(repo, f))).map((f) => item("file", f, readFileSync(join(repo, f), "utf8"))),
  ];
}

export interface ContextProblem {
  rule: "project-context-file" | "project-context-size";
  detail: string;
}

export function contextProblems(repo: string, name: string, files: string[] = []): ContextProblem[] {
  const zones = readAutonomyFile(repo).zones;
  const closed = (Array.isArray(zones) ? zones : []).filter((z) => z.closed).flatMap((z) => z.paths ?? []);
  const file = (detail: string): ContextProblem => ({ rule: "project-context-file", detail });
  const size = (detail: string): ContextProblem => ({ rule: "project-context-size", detail });
  const problems = files.flatMap((f) => {
    if (!insideRepo(f)) return [file(`${f} is outside the repo`)];
    if (closed.some((g) => matchesGlob(f, g))) return [file(`${f} is in a closed zone`)];
    return existsSync(join(repo, f)) ? [] : [file(`${f} does not exist`)];
  });
  const items = readContextItems(repo, name, files);
  for (const i of items.filter((x) => x.size > FILE_CAP)) problems.push(size(`${i.name} is ${kb(i.size)}; keep each file under 8 KB`));
  const total = items.reduce((sum, i) => sum + i.size, 0);
  if (total > CONTEXT_CAP) problems.push(size(`the context is ${kb(total)}; keep it under 24 KB in all`));
  return problems;
}

export function kb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}
