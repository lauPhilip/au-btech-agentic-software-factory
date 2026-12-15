// Changes to a project's context from the Context box: save the brief, a note or a my note; add a note, a my note or a context file (a repo
// file listed under context_files in project.yaml, keeping the file's comments); remove any item but the brief; and Mark reviewed, which sets
// review_by 90 days out. Context files are repo files, so they are edited in an editor, not here. A save or add that breaks the caps
// (8 KB per file, 24 KB in all) or names a missing, outside or closed file is refused. Each change answers with the new context view.
// Share hands the changes to context-share.ts, which opens an issue and a draft pull request.
import { existsSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseDocument } from "yaml";
import { CONTEXT_CAP, contextProblems, FILE_CAP, kb } from "../../src/context.ts";
import { contextView } from "./context.ts";
import { execIn, shareContext, type Exec } from "./context-share.ts";
import type { Hub } from "./hub.ts";
import { mineDir } from "./mine.ts";

const DIR = "factory/projects";
type Kind = "brief" | "note" | "file" | "mine";

function slug(name: string): string {
  const s = name
    .trim()
    .toLowerCase()
    .replace(/\.md$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  if (!s) throw new Error("give the note a name");
  return `${s}.md`;
}

function item(repo: string, project: string, name: string): { kind: Kind; path: string; size: number; total: number } {
  const view = contextView(repo, project);
  const hit = view.items.find((i) => i.name === name);
  if (!hit) throw new Error(`no context item "${name}"`);
  const mine = mineDir(repo, project);
  const path = hit.kind === "brief" ? join(repo, DIR, project, "context.md") : hit.kind === "mine" && mine ? join(mine, name) : join(repo, name);
  return { kind: hit.kind, path, size: hit.size, total: view.total };
}

function withYaml(repo: string, project: string, change: (doc: ReturnType<typeof parseDocument>) => void): void {
  const file = join(repo, DIR, project, "project.yaml");
  const doc = parseDocument(readFileSync(file, "utf8"));
  change(doc);
  writeFileSync(file, doc.toString());
}

const files = (repo: string, project: string): string[] =>
  (parseDocument(readFileSync(join(repo, DIR, project, "project.yaml"), "utf8")).toJS().context_files ?? []) as string[];

export function saveItem(repo: string, project: string, name: string, text: string): void {
  const it = item(repo, project, name);
  if (it.kind === "file") throw new Error(`${name} is a repo file; edit it in your editor`);
  const body = text.endsWith("\n") ? text : `${text}\n`;
  const size = Buffer.byteLength(body);
  if (size > FILE_CAP) throw new Error(`${name} would be ${kb(size)}; keep each file under 8 KB`);
  if (it.total - it.size + size > CONTEXT_CAP) throw new Error(`the context would be ${kb(it.total - it.size + size)}; keep it under 24 KB in all`);
  writeFileSync(it.path, body);
}

export function addItem(repo: string, project: string, kind: string, name: string): string {
  if (kind === "file") {
    const path = name.trim().replaceAll("\\", "/");
    const listed = files(repo, project);
    if (listed.includes(path)) throw new Error(`${path} is already a context file`);
    const before = new Set(contextProblems(repo, project, listed).map((p) => p.detail));
    const fresh = contextProblems(repo, project, [...listed, path]).filter((p) => !before.has(p.detail));
    if (fresh.length > 0) throw new Error(fresh.map((p) => p.detail).join("; "));
    withYaml(repo, project, (doc) => doc.set("context_files", [...listed, path]));
    return path;
  }
  const dir = kind === "note" ? join(repo, DIR, project, "notes") : kind === "mine" ? mineDir(repo, project) : undefined;
  if (!dir) throw new Error(kind === "mine" ? "my notes need the Wizard's data folder" : `cannot add a ${kind}`);
  const file = join(dir, slug(name));
  if (existsSync(file)) throw new Error(`${slug(name)} already exists`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `# ${name.trim().replace(/\.md$/, "")}\n`);
  return kind === "note" ? `${DIR}/${project}/notes/${slug(name)}` : slug(name);
}

export function removeItem(repo: string, project: string, name: string): void {
  const it = item(repo, project, name);
  if (it.kind === "brief") throw new Error("the brief stays; clear its text instead");
  if (it.kind !== "file") return rmSync(it.path);
  const rest = files(repo, project).filter((f) => f !== name);
  withYaml(repo, project, (doc) => (rest.length > 0 ? doc.set("context_files", rest) : doc.delete("context_files")));
}

export function markReviewed(repo: string, project: string, today = new Date()): string {
  const date = new Date(today.getTime() + 90 * 86_400_000).toISOString().slice(0, 10);
  withYaml(repo, project, (doc) => doc.set("review_by", date));
  return date;
}

export function registerContextEdit(hub: Hub, repo: string, exec: Exec = execIn(repo)): void {
  const on = (type: string, work: (d: Record<string, string>) => unknown) =>
    hub.on(type, (e, reply) => {
      const d = (e.data ?? {}) as Record<string, string>;
      try {
        if (!/^[a-z0-9-]+$/.test(String(d.project))) throw new Error(`bad project name "${d.project}"`);
        const picked = work(d);
        reply({ type: "context", data: { ...contextView(repo, d.project), ...(typeof picked === "string" && { picked }) } });
      } catch (err) {
        reply({ type: "error", data: `Not saved: ${(err as Error).message}.` });
      }
    });
  on("context.save", (d) => saveItem(repo, d.project, String(d.name), String(d.text ?? "")));
  on("context.add", (d) => addItem(repo, d.project, String(d.kind), String(d.name ?? "")));
  on("context.remove", (d) => removeItem(repo, d.project, String(d.name)));
  on("context.reviewed", (d) => void markReviewed(repo, d.project));
  hub.on("context.share", (e, reply) => {
    const project = String((e.data as Record<string, string> | undefined)?.project);
    if (!/^[a-z0-9-]+$/.test(project)) return reply({ type: "error", data: `Not shared: bad project name "${project}".` });
    shareContext(repo, project, exec).then(
      (shared) => reply({ type: "context", data: { ...contextView(repo, project), shared } }),
      (err: Error) => reply({ type: "context", data: { ...contextView(repo, project), shareError: `Not shared: ${err.message}.` } }),
    );
  });
}
