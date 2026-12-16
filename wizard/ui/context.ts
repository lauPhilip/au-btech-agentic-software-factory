// The Context box on the Project page: what the lead gets at every start (brief, notes, context files, my notes), each with its size,
// a 12-cell meter against the 24 KB cap, the review date with Mark reviewed, and what the context check says. Pick an item to read or edit it.
// Notes go into git; my notes stay on this PC; context files are repo files listed in project.yaml, edited in an editor. Save is off when
// the text would break the caps. Threads get only what the lead picks. An element, so it keeps its own draft without touching app state.
// Share opens an issue and a draft pull request with the context changes, using the user's git and gh sign-in, and links both here.
import { html, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { Light, store } from "./app.ts";
import { busy, loader } from "./loader.ts";
import type { ContextView } from "./types.ts";

type Shared = { issue: string; pr: string; files: string[] };
type View = ContextView & { picked?: string; shared?: Shared; shareError?: string };

const CELLS = 12;
const KIND = { brief: "Brief", note: "Note", file: "Context file", mine: "My note" } as const;
const ADD = [
  ["note", "Note (in git)"],
  ["mine", "My note (only on this PC)"],
  ["file", "Context file (repo path)"],
] as const;

const kb = (bytes: number): string => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`);
const bytes = (text: string) => new TextEncoder().encode(text.endsWith("\n") ? text : `${text}\n`).length;

function meter(view: ContextView): TemplateResult {
  const used = Math.min(CELLS, Math.ceil((view.total / view.cap) * CELLS));
  const label = `Context: ${kb(view.total)} of ${kb(view.cap)}`;
  return html`<span class="meter ${view.total > view.cap ? "meter--hit" : used >= CELLS * 0.75 ? "meter--warn" : ""}" role="img" aria-label=${label} title=${label}>
    ${Array.from({ length: CELLS }, (_, i) => html`<b class=${i < used ? "on" : ""}></b>`)}</span>`;
}

export class ContextBox extends Light {
  static properties = { project: { attribute: false } };
  project = "";
  private asked = "";
  private open?: string;
  private draft = "";
  private kind = "note";
  private name = "";
  private seen?: string;
  private sharing?: View;
  private shared?: Shared;
  private shareError?: string;

  private send(type: string, data: Record<string, string> = {}): void {
    store.send({ type, data: { project: this.project, ...data } });
  }

  private pick(name: string | undefined, view?: ContextView): void {
    this.open = name;
    this.draft = view?.items.find((i) => i.name === name)?.text ?? "";
    this.requestUpdate();
  }

  private editor(view: ContextView): TemplateResult | string {
    const it = view.items.find((i) => i.name === this.open);
    if (!it) return "";
    const size = bytes(this.draft);
    const total = view.total - it.size + size;
    const over =
      size > view.fileCap
        ? `This would be ${kb(size)}; keep each item under 8 KB.`
        : total > view.cap
          ? `The context would be ${kb(total)}; keep it under 24 KB.`
          : "";
    return html`<div class="form" aria-label="Edit ${it.name}">
      ${it.kind === "file" ? html`<p>A repo file. Edit it in your editor; the lead reads it at the next start.</p>` : ""}
      <textarea class="field" rows="8" aria-label="Text of ${it.name}" ?readonly=${it.kind === "file"} .value=${live(this.draft)}
        @input=${(e: Event) => ((this.draft = (e.target as HTMLTextAreaElement).value), this.requestUpdate())}></textarea>
      ${over ? html`<p role="alert">${over}</p>` : ""}
      <div class="entry__actions">
        ${it.kind === "file" ? "" : html`<button class="button" type="button" ?disabled=${Boolean(over) || this.draft === it.text} @click=${() => this.send("context.save", { name: it.name, text: this.draft })}>Save</button>`}
        ${it.kind === "brief" ? "" : html`<button class="button" type="button" @click=${() => (this.send("context.remove", { name: it.name }), this.pick(undefined))}>Remove</button>`}
        <button class="button" type="button" @click=${() => this.pick(undefined)}>Close</button>
      </div>
    </div>`;
  }

  private adder(): TemplateResult {
    const add = (e: Event) => {
      e.preventDefault();
      if (!this.name.trim()) return;
      this.send("context.add", { kind: this.kind, name: this.name.trim() });
      this.name = "";
      this.requestUpdate();
    };
    return html`<form class="entry__actions" aria-label="Add context" @submit=${add}>
      <select class="field" aria-label="Kind" @change=${(e: Event) => (this.kind = (e.target as HTMLSelectElement).value)}>
        ${ADD.map(([k, label]) => html`<option value=${k} ?selected=${k === this.kind}>${label}</option>`)}</select>
      <input class="field" aria-label="Name or path" placeholder=${this.kind === "file" ? "rules/code.md" : "release plan"} .value=${live(this.name)}
        @input=${(e: Event) => (this.name = (e.target as HTMLInputElement).value)} />
      <button class="button" type="submit">Add</button>
    </form>`;
  }

  render(): TemplateResult {
    if (this.asked !== this.project) {
      this.asked = this.project;
      this.pick(undefined);
      this.send("context.get");
    }
    const view = store.state.context?.project === this.project ? (store.state.context as View) : undefined;
    if (!view) return html`<h3>Context</h3><p>${loader("Reading the project context")}</p>`;
    if (view.picked && view.picked !== this.seen) {
      this.seen = view.picked;
      this.pick(view.picked, view);
    }
    if (this.sharing && view !== this.sharing) {
      this.sharing = undefined;
      this.shared = view.shared ?? this.shared;
      this.shareError = view.shareError;
    }
    const share = () => ((this.sharing = view), (this.shareError = undefined), this.send("context.share"), this.requestUpdate());
    return html`<h3>Context</h3>
      <p>The lead reads this at every start and restart. Threads get only what the lead picks for them.</p>
      <p>${meter(view)} ${kb(view.total)} of ${kb(view.cap)}${view.review_by ? ` · Review by ${view.review_by}` : ""}
        <button class="button" type="button" @click=${() => this.send("context.reviewed")}>Mark reviewed</button>
        <button class="button" type="button" ?disabled=${Boolean(this.sharing)} aria-busy=${this.sharing ? "true" : "false"} title="Open an issue and a draft pull request with your context changes" @click=${share}>${this.sharing ? busy("Sharing") : "Share"}</button></p>
      ${this.shareError ? html`<p role="alert">${this.shareError}</p>` : ""}
      ${this.shared ? html`<p role="status">Shared ${this.shared.files.length} files: <a href=${this.shared.pr} target="_blank" rel="noreferrer">draft pull request</a> and <a href=${this.shared.issue} target="_blank" rel="noreferrer">issue</a>.</p>` : ""}
      ${view.problems.length > 0 ? html`<ul class="readiness" aria-label="Context problems">${view.problems.map((p) => html`<li class="readiness__block"><b>✗</b> ${p}</li>`)}</ul>` : ""}
      <ul class="repos" aria-label="Context items">
        ${view.items.map(
          (i) => html`<li>
            <button class="button" type="button" aria-pressed=${i.name === this.open} @click=${() => this.pick(i.name === this.open ? undefined : i.name, view)}>${i.name}</button>
            <span class="repos__about">${KIND[i.kind]} · ${kb(i.size)}${i.kind === "mine" ? " · only on this PC" : ""}</span>
          </li>`,
        )}
      </ul>
      ${view.items.length === 0 ? html`<p>No context yet.</p>` : ""}
      ${this.editor(view)}
      ${this.adder()}`;
  }
}

customElements.define("wizard-context", ContextBox);
