// Folds the agent's work steps (tool calls and reasoning) into one group per run, shown as a single line that says what the agent is
// doing (in plain words, not the command, see doing.ts); the person can open it to see every step. Plain functions, no Lit, so the tests can run them in Node.
import type { Item } from "./types.ts";
import { doing } from "./doing.ts";

export type Step = Extract<Item, { kind: "tool" }> | (Extract<Item, { kind: "message" }> & { role: "thought" });
export type Row = Item | { kind: "steps"; steps: Step[] };

export function isStep(i: Item): i is Step {
  return i.kind === "tool" || (i.kind === "message" && i.role === "thought");
}

export function fold(items: Item[]): Row[] {
  const rows: Row[] = [];
  for (const i of items) {
    const last = rows.at(-1);
    if (!isStep(i)) rows.push(i);
    else if (last?.kind === "steps") last.steps = [...last.steps, i];
    else rows.push({ kind: "steps", steps: [i] });
  }
  return rows;
}

function words(s: Step): string {
  if (s.kind === "message") return "Thinking";
  if (s.tool === "execute") return doing(s.title);
  return s.paths.length > 0 && !s.title.includes(s.paths[0]) ? `${s.title} ${s.paths[0]}` : s.title;
}

export function summary(steps: Step[]): string {
  const tools = steps.filter((s) => s.kind === "tool");
  const active = tools.some((s) => s.status === "pending" || s.status === "in_progress");
  const failed = tools.filter((s) => s.status === "failed").length;
  const last = [...steps].reverse().find((s) => s.kind === "tool") ?? steps.at(-1)!;
  const count = `${tools.length} ${tools.length === 1 ? "step" : "steps"}`;
  if (active) return `▶ ${words(last)}`;
  if (failed > 0) return `✗ ${count}, ${failed} failed · last: ${words(last)}`;
  return tools.length === 0 ? "✓ Thought it through" : `✓ ${count} · last: ${words(last)}`;
}
