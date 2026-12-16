// Transcript items for the lead chat and thread views: messages (agent replies as Markdown), permission requests with answer buttons, thread reports, new-thread
// approval cards, and the agent's steps folded into one line that opens to show each tool call and thought. In the lead chat, replies carry
// the pixel agent icon and the person's messages a small person icon, so it reads like a chat.
import { html, nothing, type TemplateResult } from "lit";
import { markdown } from "./factory.ts";
import { fold, summary, type Row } from "./steps.ts";
import type { ApprovalCard, Item } from "./types.ts";

const ICONS = new URL("../../brand/icons.svg", import.meta.url).href;

export const STATUS: Record<string, string> = { pending: "…", in_progress: "▶", completed: "✓", failed: "✗" };

export interface Answers {
  permission(id: string, optionId?: string): void;
  approval?(id: string, ok: boolean): void;
  cards?: ApprovalCard[];
  avatars?: boolean;
}

function avatar(icon: "agent" | "person", label: string): TemplateResult {
  return html`<svg class="avatar" width="20" height="20" role="img" aria-label=${label}><use href="${ICONS}#fds-${icon}"></use></svg>`;
}

function message(role: string, text: string, avatars?: boolean): TemplateResult {
  const body = role === "agent" ? markdown(text, "entry__text") : html`<span class="entry__said">${text}</span>`;
  if (!avatars || role === "thought") return html`<li class="entry entry--${role}">${body}</li>`;
  return role === "agent"
    ? html`<li class="entry entry--${role} entry--chat">${avatar("agent", "Lead")}${body}</li>`
    : html`<li class="entry entry--${role} entry--chat">${body}${avatar("person", "You")}</li>`;
}

function approval(card: ApprovalCard | undefined, answers: Answers): TemplateResult | typeof nothing {
  if (!card) return nothing;
  return html`<li class="card">
    <h3>Start a thread? ${card.title}</h3>
    <div>${card.task}</div>
    ${
      card.answer === undefined
        ? html`<div class="entry__actions">
          <button class="button" type="button" @click=${() => answers.approval?.(card.id, true)}>Start</button>
          <button class="button" type="button" @click=${() => answers.approval?.(card.id, false)}>Decline</button>
        </div>`
        : html`<div class="label">${card.answer ? "Started" : "Declined"}</div>`
    }
  </li>`;
}

function item(i: Row, answers: Answers): TemplateResult | typeof nothing {
  switch (i.kind) {
    case "steps":
      return html`<li class="entry entry--steps"><details>
        <summary>${summary(i.steps)}</summary>
        <ul class="steps">${i.steps.map((s) => item(s, answers))}</ul>
      </details></li>`;
    case "message":
      return message(i.role, i.text, answers.avatars);
    case "report":
      return html`<li class="card card--report">${markdown(i.text, "entry__text")}</li>`;
    case "approval":
      return approval(
        answers.cards?.find((c) => c.id === i.id),
        answers,
      );
    case "tool":
      return html`<li class="entry entry--tool ${i.status === "failed" ? "error" : ""}">
        <span aria-label=${i.status}>${STATUS[i.status] ?? "·"}</span> ${i.title}
        ${i.paths.length > 0 ? html`<span class="entry__paths"> ${i.paths.join(", ")}</span>` : nothing}
      </li>`;
    case "permission":
      return html`<li class="entry entry--permission ${i.auto ? "entry--auto" : ""}" role=${i.auto || i.answer ? "listitem" : "alert"}>
        <strong>${i.auto ? "Rule answered" : "Needs your OK"}:</strong> ${i.ask}: <code>${i.title}</code>
        ${i.auto ? nothing : html`<p class="entry__why">${i.why}</p>`}
        ${i.reason ? html`<div class="label">Rule: ${i.reason}</div>` : nothing}
        ${
          i.answer
            ? html`<div class="label">Answer: ${i.options.find((o) => o.optionId === i.answer)?.name ?? i.answer}</div>`
            : html`<div class="entry__actions">
              ${i.options.map((o) => html`<button class="button" type="button" @click=${() => answers.permission(i.id, o.optionId)}>${o.name}</button>`)}
              <button class="button" type="button" title="Stop the agent's turn without an answer" @click=${() => answers.permission(i.id)}>Stop turn</button>
            </div>`
        }
      </li>`;
  }
}

export function transcript(items: Item[], answers: Answers): TemplateResult {
  return html`<ul class="list transcript" aria-label="Transcript" tabindex="0">${fold(items).map((r) => item(r, answers))}</ul>`;
}
