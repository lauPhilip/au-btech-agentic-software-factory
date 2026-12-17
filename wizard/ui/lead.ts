// Lead chat: the main place to talk to the project's lead agent. Shows its replies, tool use, thread reports and approval cards,
// and starts the lead for the selected project, once its agent is set up. "Classify new issues" (a quick job) asks the lead
// to run the Classify station with its Wizard tools. The box starts with a ">" prompt; while the lead works a solid block caret follows it and the hint says so.
// "Grill an issue" asks the lead to grill one issue against factory/intent.yaml with skills/grill. Both need GitHub, so they show only once
// gh is signed in. Until the first message the chat shows a few starter tasks to click. The box grows with the text (its height follows its scroll height, up to 8 lines in the styles) and Send sits beside it.
// Thread reports carry their thread, so the chat keeps one line per thread, the latest (state.ts).
import { html, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { Light, store, win } from "./app.ts";
import { transcript } from "./items.ts";
import { agentLabel, leadBlocker, stateLabel } from "./state.ts";
import { loadAgents } from "./agents.ts";
import { STARTERS } from "./welcome.ts";

const CLASSIFY = [
  "Run the Classify station. Call list_new_issues. For each issue, call classify_issue with a verdict: ready only when it is clear,",
  "small, in scope and has done_when criteria; needs-info when you need an answer or criteria first, with your question as the reason;",
  "out-of-scope otherwise. Add labels from the list and the zones the work would touch. Do not start threads for them yet.",
  "Then tell me what you classified, in a short list.",
].join("\n");

const GRILL = [
  "Run the Grill station on the issue I name next (or the newest open issue if I name none). Read factory/intent.yaml and follow",
  "skills/grill/SKILL.md: ask me its questions one at a time, then call grill_issue with go, reshape or kill, the goals it serves",
  "and the result as the reason. Kill only when it fits no goal or meets a kill criterion. Then tell me the verdict in one line.",
].join("\n");

const HINT = "Message the lead…";

const fit = (box: HTMLTextAreaElement | null): void => {
  if (!box) return;
  box.style.height = "auto";
  if (box.value) box.style.height = `${box.scrollHeight}px`;
  box.style.overflowY = box.scrollHeight > box.clientHeight ? "auto" : "hidden";
};

const jobs = (busy: boolean, send: (text: string) => void): TemplateResult =>
  html`<div class="composer-jobs" role="group" aria-label="Quick jobs">
    <span>Quick jobs:</span>
    <button class="button" type="button" ?disabled=${busy} title="The lead labels new GitHub issues or asks for more info. Uses GitHub." @click=${() => send(CLASSIFY)}>Classify new issues</button>
    <button class="button" type="button" ?disabled=${busy} title="The lead checks an issue against the factory's intent: go, reshape or kill. Uses GitHub." @click=${() => send(GRILL)}>Grill an issue</button>
  </div>`;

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
      const blocker = leadBlocker(store.state, project);
      return win(
        "Lead",
        html`
        <button class="button" type="button" ?disabled=${!connected || !project || !!blocker} @click=${start}>Start lead for ${project ?? "a project"}</button>
        ${blocker ? html`<p class="lead__blocker">${blocker}</p>` : ""}`,
        "",
        false,
      );
    }
    const answers = {
      permission: (requestId: string, optionId?: string) => {
        store.send({ type: "lead.answer", session: lead.id, data: { id: requestId, optionId } });
        store.apply({ type: "lead.permission.answer", session: lead.id, data: { id: requestId, optionId } });
      },
      approval: (cardId: string, ok: boolean) => store.send({ type: "thread.approve", data: { id: cardId, ok } }),
      cards: approvals,
      avatars: true,
    };
    const busy = lead.state === "working";
    const send = (text = this.draft) => {
      if (!text.trim() || busy) return;
      store.send({ type: "lead.prompt", session: lead.id, data: { text } });
      if (text === this.draft) this.draft = "";
      void this.updateComplete.then(() => fit(this.querySelector("textarea")));
      this.requestUpdate();
    };
    const github = store.state.github?.signedIn === true;
    const starters =
      lead.items.length === 0 && !busy
        ? html`<div class="lead__starters" aria-label="Starter tasks"><p>Not sure where to start? Try one:</p>
          ${STARTERS.map((t) => html`<button class="button" type="button" @click=${() => send(t)}>${t}</button>`)}</div>`
        : "";
    return win(
      `Lead · ${lead.title} · ${[agentLabel(lead), stateLabel(lead)].filter(Boolean).join(" · ")}`,
      html`
      ${transcript(lead.items, answers)}${starters}
      <div class="composer">
        <div class="composer__box">
          <span class="composer__prompt" aria-hidden="true">&gt;${busy ? html`<span class="caret"></span>` : ""}</span>
          <textarea class="composer__field" rows="1" aria-label="Message the lead" placeholder=${busy ? "Lead is working…" : HINT} .value=${live(this.draft)}
            @input=${(e: Event) => ((this.draft = (e.target as HTMLTextAreaElement).value), fit(e.target as HTMLTextAreaElement))}
            @keydown=${(e: KeyboardEvent) => e.key === "Enter" && !e.shiftKey && (e.preventDefault(), send())}></textarea>
        </div>
        <button class="button button--default" type="button" ?disabled=${busy} @click=${() => send()}>Send</button>
      </div>
      ${github ? jobs(busy, send) : ""}`,
    );
  }
}

customElements.define("wizard-lead", LeadChat);
