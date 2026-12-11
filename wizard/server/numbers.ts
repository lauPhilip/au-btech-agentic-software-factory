// Numbers for the Wizard: answers the UI's metrics.get with the same measures `factory metrics` prints, computed from this repo's local
// event log and git history, plus lessons: mistakes repeated in 3 or more threads in 14 days. Each new lesson is logged once as
// lesson.suggested. Also readiness.get with what `factory readiness` lists (without running the checks). Nothing leaves the machine.
import { readLogs } from "../../src/events/export.ts";
import { computeMetrics } from "../../src/metrics/compute.ts";
import { findLessons, newLessons } from "../../src/metrics/lessons.ts";
import { readiness, realProbe } from "../../src/readiness.ts";
import type { Hub } from "./hub.ts";
import type { Log } from "./log.ts";

export function registerNumbers(hub: Hub, repo: string, log?: Log): void {
  hub.on("metrics.get", (_e, reply) => {
    try {
      const events = readLogs(repo);
      const lessons = findLessons(events);
      for (const l of newLessons(lessons, events)) log?.("factory", "lesson.suggested", { key: l.key, what: l.what, detail: l.detail, threads: l.threads, suggestion: l.suggestion });
      reply({ type: "metrics", data: { ...computeMetrics(events, repo), lessons } });
    } catch (err) {
      reply({ type: "error", data: `Could not read the numbers: ${(err as Error).message}` });
    }
  });
  hub.on("readiness.get", (_e, reply) => {
    try {
      reply({ type: "readiness", data: readiness(repo, realProbe(repo)) });
    } catch (err) {
      reply({ type: "error", data: `Could not check readiness: ${(err as Error).message}` });
    }
  });
}
