// Data for the Triggers page (ADR-0006): each trigger from factory/wizard.yaml with whether it is paused and how many issues it took
// today, the trust stage of each zone, the Verify record the stages rest on, and the latest trigger and review events. "trigger.toggle"
// turns one trigger on or off in factory/wizard.yaml and keeps the file's comments; the Night trigger is the night_shift block.
// Tool jobs (ADR-0008) show their runs today, their last run and whether they paused; "job.run" runs one now, as a person.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isMap, isSeq, parseDocument } from "yaml";
import type { FactoryEvent } from "../../src/events/history.ts";
import type { Hub } from "./hub.ts";
import type { Mode } from "./gate.ts";
import { lastVerdicts, paused, trustStage } from "./admit.ts";
import type { Trigger } from "./triggers.ts";

export interface TriggersView {
  triggers: (Trigger & { paused?: string; today: number; last?: string })[];
  stages: { zone: string; mode: string; stage: string }[];
  verified: string;
  activity: { at: string; type: string; text: string }[];
}

const JOB_EVENTS = ["job.ran", "job.failed", "job.refused", "job.paused"];
const SHOWN = ["trigger.fired", "trigger.skipped", "trigger.paused", "review.done", ...JOB_EVENTS];
const jobOf = (e: FactoryEvent) => (e.data as { job?: string } | undefined)?.job;

function line(e: FactoryEvent): string {
  const d = (e.data ?? {}) as Record<string, unknown>;
  const issue = d.issue ? `#${String(d.issue)} ` : "";
  if (e.type === "trigger.fired") return `${issue}${String(d.outcome)}${d.reason ? `: ${String(d.reason)}` : ""} (${String(d.via)})`;
  if (e.type === "job.ran") return `${String(d.job)}: ran ${String(d.tool)} in ${String(d.ms)} ms`;
  if (JOB_EVENTS.includes(e.type)) return `${String(d.job)}: ${e.type.slice(4)}: ${String(d.reason)}`;
  if (e.type === "review.done") return `review ${d.human ? "stopped" : "done"} after ${String(d.rounds)} round(s): ${String(d.reason)}`;
  return `${issue}${e.type === "trigger.paused" ? "paused" : "skipped"}: ${String(d.reason)}`;
}

function jobRow(t: Trigger, events: FactoryEvent[], day: string, jobPaused: (name: string) => boolean) {
  const runs = events.filter((e) => JOB_EVENTS.includes(e.type) && jobOf(e) === t.name).sort((a, b) => a.at.localeCompare(b.at));
  const last = runs.at(-1);
  const today = runs.filter((e) => e.at >= day && (e.type === "job.ran" || e.type === "job.failed")).length;
  return { ...t, today, paused: jobPaused(t.name) ? "3 fails in a row" : undefined, last: last && line(last) };
}

export function triggersView(
  triggers: Trigger[],
  events: FactoryEvent[],
  modes: Record<string, Mode>,
  now = new Date(),
  jobPaused: (name: string) => boolean = () => false,
): TriggersView {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  const fired = events.filter((e) => e.type === "trigger.fired" && e.at >= day);
  const verdicts = lastVerdicts(events);
  const ok = verdicts.filter((v) => v.ok).length;
  return {
    triggers: triggers.map((t) =>
      t.then === "tool"
        ? jobRow(t, events, day, jobPaused)
        : {
            ...t,
            paused: paused(t.name, events),
            today: fired.filter((e) => (e.data as { trigger?: string }).trigger === t.name).length,
          },
    ),
    stages: Object.entries(modes).map(([zone, mode]) => ({ zone, mode, stage: trustStage(events, mode) })),
    verified: `${ok} of the last ${verdicts.length} threads`,
    activity: events
      .filter((e) => SHOWN.includes(e.type))
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 20)
      .map((e) => ({ at: e.at, type: e.type, text: line(e) })),
  };
}

export function toggleTrigger(repo: string, name: string, enabled: boolean): void {
  const file = join(repo, "factory/wizard.yaml");
  const doc = parseDocument(existsSync(file) ? readFileSync(file, "utf8") : "");
  const list = doc.get("triggers");
  const item = isSeq(list) ? list.items.find((i) => isMap(i) && i.get("name") === name) : undefined;
  if (isMap(item)) item.set("enabled", enabled);
  else if (name === "Night") doc.setIn(["night_shift", "enabled"], enabled);
  else throw new Error(`no trigger named "${name}" in factory/wizard.yaml`);
  writeFileSync(file, doc.toString());
}

interface Jobs {
  runNow(name: string): Promise<void>;
  paused(name: string): boolean;
}

export function registerTriggers(
  hub: Hub,
  repo: string,
  read: () => { triggers: Trigger[]; events: FactoryEvent[]; modes: Record<string, Mode> },
  jobs?: Jobs,
): void {
  const send = (reply: (e: { type: string; data: unknown }) => void) => {
    const { triggers, events, modes } = read();
    reply({ type: "triggers", data: triggersView(triggers, events, modes, new Date(), (n) => jobs?.paused(n) ?? false) });
  };
  hub.on("job.run", (e, reply) => {
    const name = String((e.data as { name?: string } | undefined)?.name);
    void (jobs ? jobs.runNow(name) : Promise.reject(new Error("tool jobs are not running"))).then(
      () => send(reply),
      (err: Error) => reply({ type: "error", data: err.message }),
    );
  });
  hub.on("triggers.get", (_e, reply) => send(reply));
  hub.on("trigger.toggle", (e, reply) => {
    const d = (e.data ?? {}) as { name?: string; enabled?: boolean };
    try {
      toggleTrigger(repo, String(d.name), d.enabled === true);
      send(reply);
    } catch (err) {
      reply({ type: "error", data: (err as Error).message });
    }
  });
}
