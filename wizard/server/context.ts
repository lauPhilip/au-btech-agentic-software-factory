// The project context block the lead gets at every start: the brief, then notes, context files (context_files in project.yaml) and my notes,
// with a short hash so the event log and the UI can tell versions apart. Threads never get the block; the lead passes them what they need.
// pickContext gives the items the lead names on start_thread, word for word, to add under the thread's brief.
// contextView answers the UI's context.get for the Context box on the Project page: each item with its text and size, the total against
// the caps, and what the context check would say.
// Agents on claude-agent-acp take it in the system prompt, which stays through compaction; other agents get it at the top of the first message.
import { createHash } from "node:crypto";
import { CONTEXT_CAP, contextProblems, FILE_CAP } from "../../src/context.ts";
import type { Hub } from "./hub.ts";
import { readProject } from "./projects.ts";
import type { AgentCommand } from "./runner.ts";

type ContextKind = "brief" | "note" | "file" | "mine";

export interface ContextSource {
  context: string;
  notes: { path: string; text: string }[];
  files?: { path: string; text: string }[];
  mine?: { path: string; text: string }[];
}

export interface ContextBlock {
  text: string;
  hash: string;
  items: { kind: ContextKind; name: string; size: number; text: string }[];
}

const size = (text: string) => Buffer.byteLength(text);

export function contextBlock(source: ContextSource): ContextBlock {
  const groups: [ContextKind, string, { path: string; text: string }[]][] = [
    ["note", "Notes", source.notes],
    ["file", "Context files", source.files ?? []],
    ["mine", "My notes (only on this PC)", source.mine ?? []],
  ];
  const parts = [
    source.context.trim(),
    ...groups
      .filter(([, , list]) => list.length > 0)
      .map(([, title, list]) => `## ${title}\n\n${list.map((n) => `### ${n.path}\n\n${n.text.trim()}`).join("\n\n")}`),
  ];
  const text = parts.filter(Boolean).join("\n\n");
  const items = [
    ...(source.context.trim() ? [{ kind: "brief" as const, name: "context.md", size: size(source.context), text: source.context }] : []),
    ...groups.flatMap(([kind, , list]) => list.map((n) => ({ kind, name: n.path, size: size(n.text), text: n.text }))),
  ];
  return { text, hash: createHash("sha256").update(text).digest("hex").slice(0, 4), items };
}

export function readsSystemPrompt(agent: AgentCommand): boolean {
  return [agent.command, ...agent.args].some((part) => part.includes("claude-agent-acp"));
}

export function pickContext(source: ContextSource, names: unknown): string {
  if (names === undefined) return "";
  if (!Array.isArray(names) || names.some((n) => typeof n !== "string")) throw new Error("context is a list of item names from read_context");
  const all = [{ path: "context.md", text: source.context }, ...source.notes, ...(source.files ?? []), ...(source.mine ?? [])];
  const picked = (names as string[]).map((name) => {
    const hit = all.find((i) => i.path === name || i.path.endsWith(`/${name}`));
    if (!hit) throw new Error(`no context item "${name}"; read_context lists them`);
    return `### ${hit.path}\n\n${hit.text.trim()}`;
  });
  return picked.length > 0 ? `\n\n## From the project context\n\n${picked.join("\n\n")}` : "";
}

export interface ContextView {
  project: string;
  hash: string;
  total: number;
  cap: number;
  fileCap: number;
  review_by?: string;
  items: ContextBlock["items"];
  problems: string[];
}

export function contextView(repo: string, name: string): ContextView {
  const project = readProject(repo, name);
  const { hash, items } = contextBlock(project);
  const problems = contextProblems(repo, name, project.context_files ?? []).map((p) => p.detail);
  return {
    project: name,
    hash,
    total: items.reduce((sum, i) => sum + i.size, 0),
    cap: CONTEXT_CAP,
    fileCap: FILE_CAP,
    review_by: project.review_by,
    items,
    problems,
  };
}

export function registerContext(hub: Hub, repo: string): void {
  hub.on("context.get", (e, reply) => {
    try {
      reply({ type: "context", data: contextView(repo, String((e.data as { project?: string } | undefined)?.project ?? "")) });
    } catch (err) {
      reply({ type: "error", data: `Could not read the project context: ${(err as Error).message}` });
    }
  });
}
