// Triggers page (ADR-0006): the triggers from factory/wizard.yaml with an on/off button each, how many issues each took today, and
// whether one paused itself. Then the trust stage per zone (only the factory stage starts threads), the latest trigger and review
// events, and the night shift's morning report below. The Night trigger is the night_shift block. A tool job (ADR-0008) shows how often it
// runs, its tool, its runs today and its last run, with a Run now button.
import { html, type TemplateResult } from "lit";
import { morningView } from "./morning.ts";
import { loader } from "./loader.ts";
import type { DeskEvent, MorningView, TriggersView } from "./types.ts";

type Row = TriggersView["triggers"][number];

const time = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
const state = (t: Row) => (!t.enabled ? "off" : t.paused ? `paused: ${t.paused}` : "on");
const source = (t: Row) =>
  t.on === "every"
    ? `every ${t.minutes} min`
    : t.on === "schedule"
      ? `${t.start ?? ""}–${t.end ?? ""}`
      : `${t.on}, ${t.from === "label" ? `label "${t.label}"` : t.from}`;
const then = (t: Row) => (t.then === "tool" ? `call ${t.tool}${t.last ? `. Last: ${t.last}` : ""}` : `${t.then}, stops at ${t.stopAt}`);
const today = (t: Row) => (t.then === "tool" ? `${t.today} run${t.today === 1 ? "" : "s"}` : `${t.today} of ${t.maxADay}`);

function row(t: Row, send: (event: DeskEvent) => void): TemplateResult {
  const flip = () => send({ type: "trigger.toggle", data: { name: t.name, enabled: !t.enabled } });
  const run = () => send({ type: "job.run", data: { name: t.name } });
  return html`<tr>
    <td>${t.name}</td><td>${source(t)}</td><td>${then(t)}</td><td>${today(t)}</td><td>${state(t)}</td>
    <td><button class="button" type="button" aria-label="${t.enabled ? "Turn off" : "Turn on"} ${t.name}" @click=${flip}>${t.enabled ? "Turn off" : "Turn on"}</button>
    ${t.then === "tool" ? html`<button class="button" type="button" aria-label="Run ${t.name} now" @click=${run}>Run now</button>` : ""}</td>
  </tr>`;
}

export function triggersPage(t: TriggersView | undefined, morning: MorningView | null | undefined, send: (event: DeskEvent) => void): TemplateResult {
  const report = morningView(morning, () => send({ type: "morning.get" }));
  if (!t) return html`<p>${loader("Reading the triggers")}</p>${report}`;
  return html`<div class="document">
      <h3>Triggers</h3>
      ${
        t.triggers.length === 0
          ? html`<p>No triggers yet. Add one under <code>triggers</code> in <code>factory/wizard.yaml</code>.</p>`
          : html`<table class="grid" aria-label="Triggers">
            <thead><tr><th>Name</th><th>When</th><th>Then</th><th>Today</th><th>State</th><th></th></tr></thead>
            <tbody>${t.triggers.map((r) => row(r, send))}</tbody>
          </table>`
      }
      <h3>Trust</h3>
      <p>Verify passed ${t.verified}. A trigger starts threads only in zones at the factory stage. Other zones get a label and a reason.</p>
      <table class="grid" aria-label="Trust stages">
        <thead><tr><th>Zone</th><th>Mode</th><th>Stage</th></tr></thead>
        <tbody>${t.stages.map((s) => html`<tr><td>${s.zone}</td><td>${s.mode}</td><td>${s.stage}</td></tr>`)}</tbody>
      </table>
      <h3>Latest</h3>
      ${
        t.activity.length === 0
          ? html`<p>Nothing yet.</p>`
          : html`<ul aria-label="Trigger activity">${t.activity.map((a) => html`<li>${time(a.at)}: ${a.text}</li>`)}</ul>`
      }
      <button class="button" type="button" @click=${() => send({ type: "triggers.get" })}>Refresh</button>
    </div>
    ${report}`;
}
