// Diff and checks for a thread: changed files with their zone and level, the factory check results, a Monaco side-by-side diff, and the
// button that opens a draft pull request once every file is committed and every check passes.
import { html, LitElement, nothing, type TemplateResult } from "lit";
import * as monaco from "monaco-editor/editor/editor.api";
import "monaco-editor/basic-languages/monaco.contribution";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import { store } from "./app.ts";
import type { ConversationView, FileChange } from "./types.ts";

self.MonacoEnvironment = { getWorker: () => new EditorWorker() };
monaco.editor.defineTheme("factory", {
  base: "vs",
  inherit: true,
  rules: [],
  colors: { "editor.background": "#FFFFFF", "diffEditor.insertedTextBackground": "#D9E8A880", "diffEditor.removedTextBackground": "#A8322A33", "editorLineNumber.foreground": "#8A877D" },
});

const LETTER: Record<FileChange["status"], string> = { added: "A", modified: "M", deleted: "D" };
const LANGUAGE: Record<string, string> = { ts: "typescript", tsx: "typescript", js: "javascript", md: "markdown", yml: "yaml", yaml: "yaml", json: "json", scss: "scss" };

export class Review extends LitElement {
  static properties = { thread: { attribute: false } };
  thread?: ConversationView;
  private file = 0;
  private editor?: monaco.editor.IStandaloneDiffEditor;
  private asked?: string;

  protected createRenderRoot(): HTMLElement {
    return this;
  }

  private ask(type: string): void {
    if (this.thread) store.send({ type, session: this.thread.id });
  }

  updated(): void {
    const t = this.thread;
    if (t && this.asked !== `${t.id}:${t.state}`) {
      this.asked = `${t.id}:${t.state}`;
      this.ask("review.get");
    }
    const host = this.querySelector<HTMLElement>(".diff");
    if (host && !this.editor) {
      this.editor = monaco.editor.createDiffEditor(host, { readOnly: true, automaticLayout: true, theme: "factory", fontFamily: "VT323, monospace", fontSize: 17, minimap: { enabled: false } });
    }
    const f = t?.files?.[this.file];
    if (!this.editor || !f) return;
    const old = this.editor.getModel();
    const language = LANGUAGE[f.path.split(".").pop() ?? ""] ?? "plaintext";
    this.editor.setModel({ original: monaco.editor.createModel(f.oldText, language), modified: monaco.editor.createModel(f.newText, language) });
    old?.original.dispose();
    old?.modified.dispose();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    const model = this.editor?.getModel();
    this.editor?.dispose();
    model?.original.dispose();
    model?.modified.dispose();
    this.editor = undefined;
  }

  render(): TemplateResult {
    const t = this.thread;
    const files = t?.files ?? [];
    const pass = t?.checks?.ok === true;
    const committed = files.length > 0 && files.every((f) => f.committed);
    const hint = t?.prUrl ? "Draft PR opened" : !committed ? "The agent must commit its changes first" : !pass ? "Every check must pass first" : "Ready for a draft PR";
    return html`<div class="review__top">
        <ul class="list review__files" aria-label="Changed files">
          ${files.length === 0 ? html`<li>No changes yet</li>` : nothing}
          ${files.map((f, i) => html`<li><button type="button" aria-current=${i === this.file} @click=${() => ((this.file = i), this.requestUpdate())}>
            ${LETTER[f.status]} ${f.path} <span class="badge">${f.zone}:${f.level}</span>${f.committed ? nothing : html`<span class="warn"> uncommitted</span>`}</button></li>`)}
        </ul>
        <ul class="list review__checks" aria-label="Checks">
          ${t?.checks && t.checks.results.length === 0 ? html`<li class="error">Checks could not run<div class="review__detail">${(t.checks.output ?? "").trim().split("\n").slice(-6).join("\n")}</div></li>` : nothing}
          ${t?.checks ? t.checks.results.map((r) => html`<li class=${r.ok ? "ok" : "error"}>${r.ok ? "✓" : "✗"} ${r.name}${r.details.map((d) => html`<div class="review__detail">${d}</div>`)}</li>`) : html`<li>Checks run after each agent turn</li>`}
        </ul>
      </div>
      <div class="diff"></div>
      <div class="composer">
        <button class="button" type="button" @click=${() => this.ask("review.get")}>Refresh</button>
        <button class="button" type="button" @click=${() => this.ask("checks.run")}>Run checks</button>
        <span class="label">${t?.prUrl ? html`<a href=${t.prUrl} target="_blank" rel="noreferrer">${hint}</a>` : hint}</span>
        <button class="button" type="button" ?disabled=${!pass || !committed || Boolean(t?.prUrl)} @click=${() => this.ask("pr.open")}>Open draft PR</button>
      </div>`;
  }
}

customElements.define("wizard-review", Review);
