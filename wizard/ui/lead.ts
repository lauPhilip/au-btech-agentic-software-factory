// Lead chat: the main place to talk to the project's lead agent. Shows its replies, tool use, thread reports and approval cards,
// and starts the lead for the selected project. Before a lead runs it shows the first-run steps.
import { html, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { Light, store, win } from "./app.ts";
import { transcript } from "./items.ts";
import { agentLabel, stateLabel } from "./state.ts";
import { loadAgents } from "./agents.ts";
import { welcome } from "./welcome.ts";

export class LeadChat extends Light {
  private draft = "";

  updated(): void {
    this.querySelector(".transcript")?.lastElementChild?.scrollIntoView?.({ block: "end" });
  }

  render(): TemplateResult {
    const { lead: id, leads, project, approvals, connected } = store.state;
    const lead = id ? leads[id] : undefined;
    if (!lead) {
      const start = () => store.send({ type: "lead.start", data: { project } });
      if (!store.state.agents) loadAgents();
      return win("Lead", html`${welcome(store.state)}
        <button class="button" type="button" ?disabled=${!connected || !project} @click=${start}>Start lead for ${project ?? "a project"}</button>`, "", false);
    }
    const answers = {
      permission: (requestId: string, optionId?: string) => {
        store.send({ type: "lead.answer", session: lead.id, data: { id: requestId, optionId } });
        store.apply({ type: "lead.permission.answer", session: lead.id, data: { id: requestId, optionId } });
      },
      approval: (cardId: string, ok: boolean) => store.send({ type: "thread.approve", data: { id: cardId, ok } }),
      cards: approvals,
    };
    const busy = lead.state === "working";
    const send = () => {
      if (!this.draft.trim() || busy) return;
      store.send({ type: "lead.prompt", session: lead.id, data: { text: this.draft } });
      this.draft = "";
      this.requestUpdate();
    };
    return win(`Lead · ${lead.title} · ${[agentLabel(lead), stateLabel(lead)].filter(Boolean).join(" · ")}`, html`
      ${transcript(lead.items, answers)}
      <div class="composer">
        <textarea class="field" rows="2" aria-label="Message the lead" .value=${live(this.draft)}
          @input=${(e: Event) => (this.draft = (e.target as HTMLTextAreaElement).value)}
          @keydown=${(e: KeyboardEvent) => e.key === "Enter" && !e.shiftKey && (e.preventDefault(), send())}></textarea>
        <button class="button" type="button" ?disabled=${busy} @click=${send}>Send</button>
      </div>`);
  }
}

customElements.define("wizard-lead", LeadChat);
