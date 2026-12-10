// Threads panel: one window with every thread, its state and agent (a LOCAL badge for local models), and the open thread below
// with tabs for the agent's transcript, the proposal, its terminal, and the diff and checks. Threads are started by the lead or by hand.
import { html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { Light, store, win } from "./app.ts";
import { STATUS, transcript } from "./items.ts";
import { agentLabel, LABELS, stateLabel } from "./state.ts";
import { proposal } from "./factory.ts";
import "./terminal.ts";
import "./review.ts";
import { blockedReason } from "./blocked.ts";

export class ThreadList extends Light {
  private draft = "";

  render(): TemplateResult {
    const { threads, selected, connected } = store.state;
    const list = Object.values(threads).filter((t) => t.state !== "stopped" || t.id === selected);
    const start = () => {
      if (!this.draft.trim()) return;
      store.send({ type: "session.start", data: { prompt: this.draft } });
      this.draft = "";
      this.requestUpdate();
    };
    return win("Threads", html`
      <ul class="list" aria-label="Threads">
        ${list.length === 0 ? html`<li>No threads yet. Ask the lead, or start one below.</li>` : nothing}
        ${list.map((t) => html`<li><button type="button" aria-current=${t.id === selected} @click=${() => store.send({ type: "select", session: t.id })}>
          ${t.title || t.branch || t.id.slice(0, 8)} <span class="state state--${t.state}">${LABELS[t.state]}</span>
          ${t.local ? html`<span class="badge">LOCAL</span>` : nothing}
          ${t.pending > 0 ? html`<span class="badge"> ? ${t.pending}</span>` : nothing}
          ${blockedReason(t) ? html`<span class="thread-why">${blockedReason(t)}</span>` : nothing}
        </button></li>`)}
      </ul>
      <div class="composer">
        <input class="field" aria-label="New thread" placeholder="New thread: describe one task" .value=${live(this.draft)}
          @input=${(e: Event) => (this.draft = (e.target as HTMLInputElement).value)}
          @keydown=${(e: KeyboardEvent) => e.key === "Enter" && start()} />
        <button class="button" type="button" ?disabled=${!connected} @click=${start}>Start</button>
      </div>
      <wizard-thread></wizard-thread>`);
  }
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
              ${t.plan.length > 0 ? html`<ol class="plan" aria-label="Plan">${t.plan.map((p) => html`<li>${STATUS[p.status] ?? "·"} ${p.content}</li>`)}</ol>` : nothing}
              ${transcript(t.items, answers)}
              <div class="composer">
                <input class="field" aria-label="Follow up" .value=${live(this.draft)} ?disabled=${busy || !open}
                  @input=${(e: Event) => (this.draft = (e.target as HTMLInputElement).value)} @keydown=${(e: KeyboardEvent) => e.key === "Enter" && follow()} />
                <button class="button" type="button" ?disabled=${busy || !open} @click=${follow}>Send</button>
                <button class="button" type="button" ?disabled=${!busy} @click=${() => store.send({ type: "session.cancel", session: t.id })}>Stop</button>
                <button class="button" type="button" ?disabled=${!open} @click=${() => store.send({ type: "session.done", session: t.id })}>Done</button>
              </div>`;
    return html`<section class="thread-pane" aria-label="Thread">
      <h3 class="thread-pane__title">${[t.title || t.branch, agentLabel(t), stateLabel(t)].filter(Boolean).join(" · ")}</h3>
      ${blockedReason(t) ? html`<p class="thread-pane__blocked" role="status"><strong>Blocked:</strong> ${blockedReason(t)}</p>` : nothing}
      <div class="tabs" role="tablist">
        ${TABS.map((name) => html`<button type="button" role="tab" class="tabs__tab" aria-selected=${this.tab === name} @click=${() => this.open(name, t.id)}>${name}</button>`)}
      </div>
      <div class="thread-pane__body">${body}</div>
    </section>`;
  }
}

customElements.define("wizard-threads", ThreadList);
customElements.define("wizard-thread", ThreadView);
