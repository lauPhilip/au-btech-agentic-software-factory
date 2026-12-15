// Data for the Triggers page (ADR-0006): each trigger from factory/wizard.yaml with whether it is paused and how many issues it took
// today, the trust stage of each zone, the Verify record the stages rest on, and the latest trigger and review events. "trigger.toggle"
// turns one trigger on or off in factory/wizard.yaml and keeps the file's comments; the Night trigger is the night_shift block.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isMap, isSeq, parseDocument } from "yaml";
import type { FactoryEvent } from "../../src/events/history.ts";
import type { Hub } from "./hub.ts";
import type { Mode } from "./gate.ts";
import { paused, trustStage } from "./admit.ts";
import type { Trigger } from "./triggers.ts";

export interface TriggersView {
  triggers: (Trigger & { paused?: string; today: number })[];
  stages: { zone: string; mode: string; stage: string }[];
  verified: string;
  activity: { at: string; type: string; text: string }[];
}

const SHOWN = ["trigger.fired", "trigger.skipped", "trigger.paused", "review.done"];

function line(e: FactoryEvent): string {
  const d = (e.data ?? {}) as Record<string, unknown>;
  const issue = d.issue ? `#${String(d.issue)} ` : "";
  if (e.type === "trigger.fired") return `${issue}${String(d.outcome)}${d.reason ? `: ${String(d.reason)}` : ""} (${String(d.via)})`;
  if (e.type === "review.done") return `review ${d.human ? "stopped" : "done"} after ${String(d.rounds)} round(s): ${String(d.reason)}`;
  return `${issue}${e.type === "trigger.paused" ? "paused" : "skipped"}: ${String(d.reason)}`;
}

export function triggersView(triggers: Trigger[], events: FactoryEvent[], modes: Record<string, Mode>, now = new Date()): TriggersView {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  const fired = events.filter((e) => e.type === "trigger.fired" && e.at >= day);
  const verdicts = events
    .filter((e) => e.type === "verify.verdict")
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-10);
  const ok = verdicts.filter((e) => (e.data as { verdict?: string }).verdict === "verified").length;
  return {
    triggers: triggers.map((t) => ({
      ...t,
      paused: paused(t.name, events),
      today: fired.filter((e) => (e.data as { trigger?: string }).trigger === t.name).length,
    })),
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

export function registerTriggers(hub: Hub, repo: string, read: () => { triggers: Trigger[]; events: FactoryEvent[]; modes: Record<string, Mode> }): void {
  const send = (reply: (e: { type: string; data: unknown }) => void) => {
    const { triggers, events, modes } = read();
    reply({ type: "triggers", data: triggersView(triggers, events, modes) });
  };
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
