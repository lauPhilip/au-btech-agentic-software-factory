// Threads panel: one window with every thread, its state and agent (a LOCAL badge for local models), and the open thread below
// with tabs for the agent's transcript, the proposal, its terminal, and the diff and checks. Only the lead starts threads.
// Minimize, or a click on the open row, closes the thread again so the list and the normal layout come back. A working thread gets a busy ticker, slower when the agent is quiet. A plan step that is done ticks in. The thread title has a budget meter.
import { html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { Light, store, win } from "./app.ts";
import { STATUS, transcript } from "./items.ts";
import { agentLabel, LABELS, stateLabel, usageLabel } from "./state.ts";
import { proposal } from "./factory.ts";
import "./terminal.ts";
import "./review.ts";
import { blockedReason, BUDGET_GAP } from "./blocked.ts";
import { onTabKey } from "./tabs.ts";
import type { ConversationView } from "./types.ts";
import { budgetCells, CELLS } from "./motion.ts";
import { ticker } from "./loader.ts";

export class ThreadList extends Light {
  render(): TemplateResult {
    const { threads, selected } = store.state;
    const list = Object.values(threads).filter((t) => t.state !== "stopped" || t.id === selected);
    return win(
      "Threads",
      html`
      <ul class="list" aria-label="Threads">
        ${list.length === 0 ? html`<li>No threads yet. Ask the lead to plan the work and it starts them.</li>` : nothing}
        ${list.map(
          (
            t,
          ) => html`<li><button type="button" aria-current=${t.id === selected} @click=${() => store.send({ type: "select", session: t.id === selected ? undefined : t.id })}>
          ${t.title || t.branch || t.id.slice(0, 8)} ${t.state === "working" ? ticker(Boolean(t.quiet)) : nothing}<span class="state state--${t.state}">${LABELS[t.state]}</span>
          ${t.local ? html`<span class="badge">LOCAL</span>` : nothing}
          ${t.pending > 0 ? html`<span class="badge"> ? ${t.pending}</span>` : nothing}
          ${blockedReason(t) ? html`<span class="thread-why">${blockedReason(t)}</span>` : nothing}
        </button></li>`,
        )}
      </ul>
      <wizard-thread></wizard-thread>`,
    );
  }
}

function meter(t: ConversationView): TemplateResult {
  const used = budgetCells(t);
  const hit = Boolean(t.gap?.startsWith(BUDGET_GAP));
  const label = hit ? "Budget: paused" : `Budget: ${used} of ${CELLS} used`;
  return html`<span class="meter ${hit ? "meter--hit" : used >= CELLS * 0.8 ? "meter--warn" : ""}" role="img" aria-label=${label} title=${label}>
    ${Array.from({ length: CELLS }, (_, i) => html`<b class=${i < used ? "on" : ""}></b>`)}</span>`;
}

const TABS = ["Agent", "Proposal", "Terminal", "Diff and checks"] as const;

export class ThreadView extends Light {
  private tab: (typeof TABS)[number] = "Agent";
  private draft = "";
  private note = { value: "" };

  private open(tab: (typeof TABS)[number], id: string): void {
    this.tab = tab;
    if (tab === "Proposal") store.send({ type: "review.get", session: id });
    this.requestUpdate();
  }

  render(): TemplateResult {
    const { threads, selected } = store.state;
    const t = selected ? threads[selected] : undefined;
    if (!t) return html`<p class="thread-pane__empty">Pick a thread to see its work. Each thread runs in its own git worktree and branch.</p>`;
    const open = t.state !== "done" && t.state !== "stopped";
    const busy = t.state === "working" || t.state === "waiting";
    const answers = {
      permission: (id: string, optionId?: string) => store.send({ type: "permission.answer", session: t.id, data: { id, optionId } }),
    };
    const follow = () => {
      if (!this.draft.trim()) return;
      store.send({ type: "session.prompt", session: t.id, data: { prompt: this.draft } });
      this.draft = "";
      this.requestUpdate();
    };
    const body =
      this.tab === "Proposal"
        ? proposal(t, this.note)
        : this.tab === "Terminal"
          ? html`<wizard-terminal .items=${t.items}></wizard-terminal>`
          : this.tab === "Diff and checks"
            ? html`<wizard-review .thread=${t}></wizard-review>`
            : html`
              ${t.plan.length > 0 ? html`<ol class="plan" aria-label="Plan">${t.plan.map((p) => html`<li class="plan__step plan__step--${p.status}"><span class="plan__mark">${STATUS[p.status] ?? "·"}</span> ${p.content}</li>`)}</ol>` : nothing}
              ${transcript(t.items, answers)}
              <div class="composer">
                <input class="field" aria-label="Follow up" .value=${live(this.draft)} ?disabled=${busy || !open}
                  @input=${(e: Event) => (this.draft = (e.target as HTMLInputElement).value)} @keydown=${(e: KeyboardEvent) => e.key === "Enter" && follow()} />
                <button class="button" type="button" ?disabled=${busy || !open} @click=${follow}>Send</button>
                <button class="button" type="button" ?disabled=${!busy} @click=${() => store.send({ type: "session.cancel", session: t.id })}>Stop</button>
                <button class="button" type="button" ?disabled=${!open} @click=${() => store.send({ type: "session.done", session: t.id })}>Done</button>
                ${t.gap?.startsWith(BUDGET_GAP) ? html`<button class="button" type="button" @click=${() => store.send({ type: "budget.add", session: t.id })}>Add budget</button>` : nothing}
              </div>`;
    return html`<section class="thread-pane" aria-label="Thread">
      <header class="thread-pane__head">
        <h3 class="thread-pane__title">${[t.title || t.branch, agentLabel(t), stateLabel(t), usageLabel(t.usage)].filter(Boolean).join(" · ")}</h3>
        ${t.budget ? meter(t) : nothing}
        <button type="button" class="button thread-pane__min" title="Minimize thread" aria-label="Minimize thread" @click=${() => store.send({ type: "select", session: undefined })}>_</button>
      </header>
      ${blockedReason(t) ? html`<p class="thread-pane__blocked" role="status"><strong>Blocked:</strong> ${blockedReason(t)}</p>` : nothing}
      <div class="tabs" role="tablist" @keydown=${onTabKey}>
        ${TABS.map((name) => html`<button type="button" role="tab" class="tabs__tab" aria-selected=${this.tab === name} tabindex=${this.tab === name ? 0 : -1} @click=${() => this.open(name, t.id)}>${name}</button>`)}
      </div>
      <div class="thread-pane__body">${body}</div>
    </section>`;
  }
}

customElements.define("wizard-threads", ThreadList);
customElements.define("wizard-thread", ThreadView);
