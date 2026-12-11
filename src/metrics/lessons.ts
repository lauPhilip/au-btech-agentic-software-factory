// Lessons from repeated mistakes: finds the same failed check, or a "not verified" verdict, in several Wizard threads within a time window,
// and suggests turning it into a rule, skill or test so agents get it right the first time. Details are normalised (numbers, quoted names
// and file positions removed) so the same mistake in different files counts once per thread. Local data only. formatLessons writes them
// as Markdown for a team show-and-tell.
import type { FactoryEvent } from "../events/history.js";

export interface Lesson {
  key: string;
  what: string;
  detail: string;
  threads: string[];
  suggestion: string;
}

export interface LessonOptions {
  now?: Date;
  days?: number;
  min?: number;
}

type Result = { name: string; ok: boolean; details?: string[] };

const normalise = (line: string) =>
  line
    .replace(/\S+\.\w+:\d+(:\d+)?/g, "<file>")
    .replace(/(['"`]).*?\1/g, "…")
    .replace(/\d+/g, "#")
    .replace(/\s+/g, " ")
    .trim();

function suggest(check: string): string {
  if (/lint|format|style|types?|tsc/i.test(check)) return "Add a line to AGENTS.md or rules/ so agents follow it before the check runs.";
  if (/test/i.test(check)) return "Add the missing step to a skill (how to run and fix tests here), or a test helper agents can reuse.";
  return "Turn it into a rule with a check, a skill step, or a test.";
}

function mistakes(e: FactoryEvent): { key: string; what: string; detail: string; suggestion: string }[] {
  const data = (e.data ?? {}) as { results?: Result[]; verdict?: string };
  if (e.type === "verify.verdict" && data.verdict === "not verified")
    return [{ key: "verify:not verified", what: "Verify said not verified", detail: "the verifier rejected the change", suggestion: "Make proposals name how to check the result, and add the test the verifier missed." }];
  if (e.type !== "checks") return [];
  return (data.results ?? [])
    .filter((r) => !r.ok)
    .map((r) => {
      const first = (r.details ?? []).find((d) => /error|fail|✗/i.test(d)) ?? r.details?.[0] ?? "";
      const detail = normalise(first) || "failed";
      return { key: `check:${r.name}:${detail}`, what: `Check "${r.name}" failed`, detail, suggestion: suggest(r.name) };
    });
}

export function findLessons(events: FactoryEvent[], options: LessonOptions = {}): Lesson[] {
  const since = (options.now ?? new Date()).getTime() - (options.days ?? 14) * 86_400_000;
  const found = new Map<string, Lesson>();
  for (const e of events) {
    if (Date.parse(e.at) < since) continue;
    for (const m of mistakes(e)) {
      const lesson = found.get(m.key) ?? { ...m, threads: [] };
      if (!lesson.threads.includes(e.session)) lesson.threads.push(e.session);
      found.set(m.key, lesson);
    }
  }
  return [...found.values()].filter((l) => l.threads.length >= (options.min ?? 3)).sort((a, b) => b.threads.length - a.threads.length);
}

export function newLessons(lessons: Lesson[], events: FactoryEvent[]): Lesson[] {
  const known = new Set(events.filter((e) => e.type === "lesson.suggested").map((e) => (e.data as { key?: string } | undefined)?.key));
  return lessons.filter((l) => !known.has(l.key));
}

export function formatLessons(lessons: Lesson[], days: number): string {
  const lines = [`# Lessons from the last ${days} days`, ""];
  if (lessons.length === 0) lines.push("No mistake repeated in 3 or more threads. Nothing to share this time.");
  for (const l of lessons) lines.push(`## ${l.what} in ${l.threads.length} threads`, "", `- Mistake: \`${l.detail}\``, `- Threads: ${l.threads.join(", ")}`, `- Suggestion: ${l.suggestion}`, "");
  return lines.join("\n").trimEnd();
}
