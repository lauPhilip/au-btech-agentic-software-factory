// Deliver tab (station 7): each environment from factory/delivery.yaml with the commit it runs and the commit waiting, a Deploy button and a
// Roll back button for a person, the steps of the last run, and a yes/no card when a smoke check fails and the rollback needs a person.
import { html, nothing, type TemplateResult } from "lit";
import type { DeliverState, DeskEvent, EnvironmentView } from "./types.ts";
import { loader, note } from "./loader.ts";

type Send = (event: DeskEvent) => void;

const short = (sha?: string) => sha?.slice(0, 7) ?? "";

export function reduceDeliver(state: DeliverState | undefined, event: DeskEvent): DeliverState {
  const now = state ?? { environments: [] };
  const data = (event.data ?? {}) as Record<string, unknown>;
  switch (event.type) {
    case "deliver":
      return { ...now, ...(event.data as DeliverState) };
    case "deliver.running":
      return { ...now, running: String(data.env), result: undefined, ask: undefined };
    case "deliver.ask":
      return { ...now, ask: { env: String(data.env), question: String(data.question) } };
    case "deliver.answer":
      return { ...now, ask: undefined };
    case "deliver.result":
      return { ...now, running: undefined, ask: undefined, result: event.data as DeliverState["result"] };
    default:
      return now;
  }
}

function row(e: EnvironmentView, busy: boolean, send: Send): TemplateResult {
  const env = { env: e.name };
  return html`<tr>
    <th>${e.name}</th>
    <td>${e.current ? html`<code>${short(e.current)}</code>` : "nothing yet"}</td>
    <td>${e.waiting ? html`<code>${short(e.waiting)}</code>` : "up to date"}</td>
    <td>
      <button type="button" class="button" ?disabled=${busy || !e.waiting} @click=${() => send({ type: "deliver.run", data: env })}>Deploy ${short(e.waiting)}</button>
      <button type="button" class="button" ?disabled=${busy || !e.previous} @click=${() => send({ type: "deliver.rollback", data: env })}>Roll back${e.previous ? ` to ${short(e.previous)}` : ""}</button>
    </td>
  </tr>`;
}

export function deliverTab(state: DeliverState | undefined, send: Send): TemplateResult {
  if (!state) return html`<p>${loader("Loading environments")}</p>`;
  const { ask, result, running } = state;
  return html`<div class="document deliver">
    <p>Deploys run the commands in factory/delivery.yaml. Only a person starts one; agents cannot.</p>
    ${state.error ? html`<p class="warn">${state.error}</p>` : nothing}
    ${
      state.environments.length > 0
        ? html`<table class="grid" aria-label="Environments">
          <thead><tr><th>Environment</th><th>Running</th><th>Waiting</th><th></th></tr></thead>
          <tbody>${state.environments.map((e) => row(e, running !== undefined, send))}</tbody>
        </table>
        <p>${
          state.environments
            .filter((e) => e.auto)
            .map((e) => e.name)
            .join(", ") || "No environment"
        } may roll back on its own when every zone the change touched is auto. The rest ask you.</p>`
        : nothing
    }
    ${running ? html`<p>${note(`Working on ${running}`)}</p>` : nothing}
    ${
      ask
        ? html`<div class="card" role="alertdialog" aria-label="Roll back?">
          <p><b>${ask.question}</b></p>
          <div class="entry__actions">
            <button type="button" class="button" @click=${() => send({ type: "deliver.answer", data: { env: ask.env, yes: true } })}>Roll back now</button>
            <button type="button" class="button" @click=${() => send({ type: "deliver.answer", data: { env: ask.env, yes: false } })}>Leave it</button>
          </div>
        </div>`
        : nothing
    }
    ${
      result
        ? html`<h3>${result.ok ? "✓" : "✗"} ${result.env}${result.sha ? html` at <code>${short(result.sha)}</code>` : nothing}</h3>
          ${result.reason ? html`<p>${result.reason}</p>` : nothing}
          <ul class="deliver__steps">${result.steps.map(
            (s) => html`<li class=${s.ok ? "ok" : "error"}>${s.ok ? "✓" : "✗"} ${s.name}: <code>${s.command}</code>
            ${s.ok ? nothing : html`<details><summary>Show details</summary><div class="review__detail">${s.output.trim().split("\n").slice(-6).join("\n")}</div></details>`}</li>`,
          )}</ul>`
        : nothing
    }
  </div>`;
}
