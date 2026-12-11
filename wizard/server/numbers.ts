// Numbers for the Wizard: answers the UI's metrics.get with the same measures `factory metrics` prints, computed from this repo's local
// event log and git history, and readiness.get with what `factory readiness` lists (without running the checks). Nothing leaves the machine.
import { readLogs } from "../../src/events/export.ts";
import { computeMetrics } from "../../src/metrics/compute.ts";
import { readiness, realProbe } from "../../src/readiness.ts";
import type { Hub } from "./hub.ts";

export function registerNumbers(hub: Hub, repo: string): void {
  hub.on("metrics.get", (_e, reply) => {
    try {
      reply({ type: "metrics", data: computeMetrics(readLogs(repo), repo) });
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
