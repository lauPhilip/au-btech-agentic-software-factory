// Lessons from repeated mistakes: finds the same failed check, or a "not verified" verdict, in several Wizard threads within a time window,
// and suggests turning it into a rule, skill or test so agents get it right the first time. Details are normalised (numbers, quoted names
// and file positions removed) so the same mistake in different files counts once per thread. Local data only. formatLessons writes them
// as Markdown for a team show-and-tell. A review finding (review.findings) counts as a lesson once it repeats: in 2 or more threads, or in
// 2 or more files of one pull request. For those, ruleDraft writes a factory/conventions.yaml entry for a person to finish and approve.
import type { FactoryEvent } from "../events/history.js";

export interface Lesson {
  key: string;
  what: string;
  detail: string;
  threads: string[];
  places: string[];
  suggestion: string;
}

export interface LessonOptions {
  now?: Date;
  days?: number;
  min?: number;
}

type Result = { name: string; ok: boolean; details?: string[] };
type Mistake = { key: string; what: string; detail: string; suggestion: string; place?: string };

const RULE_HINT = "Draft a rule in factory/conventions.yaml or eslint.config.js (factory lessons --rules), and open it as a draft PR for a person to approve.";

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

function mistakes(e: FactoryEvent): Mistake[] {
  const data = (e.data ?? {}) as { results?: Result[]; verdict?: string; findings?: { file?: string; message?: string }[] };
  if (e.type === "review.findings")
    return (data.findings ?? []).map((f) => {
      const detail = normalise(f.message ?? "") || "review finding";
      return { key: `review:${detail}`, what: "Review found", detail, suggestion: RULE_HINT, place: `${e.session}:${f.file ?? ""}` };
    });
  if (e.type === "verify.verdict" && data.verdict === "not verified")
    return [
      {
        key: "verify:not verified",
        what: "Verify said not verified",
        detail: "the verifier rejected the change",
        suggestion: "Make proposals name how to check the result, and add the test the verifier missed.",
      },
    ];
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
      const { place, ...rest } = m;
      const lesson = found.get(m.key) ?? { ...rest, threads: [], places: [] };
      if (!lesson.threads.includes(e.session)) lesson.threads.push(e.session);
      if (place && !lesson.places.includes(place)) lesson.places.push(place);
      found.set(m.key, lesson);
    }
  }
  const repeated = (l: Lesson) => (l.key.startsWith("review:") ? l.threads.length >= 2 || l.places.length >= 2 : l.threads.length >= (options.min ?? 3));
  return [...found.values()].filter(repeated).sort((a, b) => b.threads.length - a.threads.length);
}

export function newLessons(lessons: Lesson[], events: FactoryEvent[]): Lesson[] {
  const known = new Set(events.filter((e) => e.type === "lesson.suggested").map((e) => (e.data as { key?: string } | undefined)?.key));
  return lessons.filter((l) => !known.has(l.key));
}

export function ruleDraft(lesson: Lesson): string {
  const id =
    lesson.detail
      .toLowerCase()
      .replace(/[^a-z]+/g, "-")
      .replace(/^-|-$/g, "")
      .split("-")
      .slice(0, 5)
      .join("-") || "review-rule";
  const files = [...new Set(lesson.places.map((p) => p.slice(p.indexOf(":") + 1)).filter(Boolean))];
  return [
    `  # Draft from ${lesson.threads.length} thread(s) and ${lesson.places.length} place(s): ${files.join(", ")}. A person finishes and approves it.`,
    `  - id: ${id}`,
    `    files: '${files.some((f) => f.startsWith("wizard/")) ? "^wizard/.*\\.ts$" : "^(src|wizard)/.*\\.ts$"}'`,
    "    detect:",
    "      regex:",
    "        pattern: 'TODO: the code shape the reviewer flagged'",
    `    message: ${JSON.stringify(lesson.detail)}`,
    "    context:",
    "      - rules/review.md",
  ].join("\n");
}

export function formatLessons(lessons: Lesson[], days: number): string {
  const lines = [`# Lessons from the last ${days} days`, ""];
  if (lessons.length === 0) lines.push("No mistake repeated in 3 or more threads. Nothing to share this time.");
  for (const l of lessons)
    lines.push(
      `## ${l.what} in ${l.threads.length} threads`,
      "",
      `- Mistake: \`${l.detail}\``,
      `- Threads: ${l.threads.join(", ")}`,
      `- Suggestion: ${l.suggestion}`,
      "",
    );
  return lines.join("\n").trimEnd();
}
