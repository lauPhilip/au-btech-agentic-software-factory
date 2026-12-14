// Numbers for the Wizard: answers the UI's metrics.get with the same measures `factory metrics` prints, computed from this repo's local
// event log and git history, plus lessons: mistakes repeated in 3 or more threads in 14 days. Each new lesson is logged once as
// lesson.suggested. Also readiness.get with what `factory readiness` lists. With { run: true } it also tries each check once, in a child
// process (the bundled CLI, `readiness --run --json`) so the window never freezes; readiness.running says it started. Nothing leaves the machine.
import { readLogs } from "../../src/events/export.ts";
import { computeMetrics } from "../../src/metrics/compute.ts";
import { findLessons, newLessons } from "../../src/metrics/lessons.ts";
import { readiness, realProbe } from "../../src/readiness.ts";
import { execFile } from "node:child_process";
import { BUNDLED_CLI } from "./checks.ts";
import type { Hub } from "./hub.ts";
import type { Log } from "./log.ts";

export function registerNumbers(hub: Hub, repo: string, log?: Log, cli = BUNDLED_CLI): void {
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
  hub.on("readiness.get", (e, reply) => {
    if ((e.data as { run?: boolean } | undefined)?.run) {
      reply({ type: "readiness.running", data: true });
      const env = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
      execFile(process.execPath, [cli, "readiness", "--run", "--json"], { cwd: repo, env, maxBuffer: 10_000_000 }, (err, out) => {
        try {
          reply({ type: "readiness", data: JSON.parse(out) });
        } catch {
          reply({ type: "readiness", data: undefined });
          reply({ type: "error", data: `Could not try the checks: ${err?.message ?? "no answer"}` });
        }
      });
      return;
    }
    try {
      reply({ type: "readiness", data: readiness(repo, realProbe(repo)) });
    } catch (err) {
      reply({ type: "error", data: `Could not check readiness: ${(err as Error).message}` });
    }
  });
}
