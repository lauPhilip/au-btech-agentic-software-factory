// Diff and checks for a thread: changed files with their zone and mode, the factory check results, a side-by-side diff (Monaco, loaded
// only when this tab first opens), the verifier's findings with a link to their file, and the button that opens a draft pull request once every file is committed and every check passes.
// Verify screenshots show before and after, side by side per page and width, with the page's console errors. Run all checks shows a pixel bar until the results come. A verdict lands like a stamp. When Verify found a duplicate to reuse or merge, the PR hint says so.
// When the proof gate holds the PR (no current proof), a person can still open it with a reason, which the Wizard logs.
// The proof record shows as one row per criterion with its status and the proof the Wizard checked, marked out of date after a new commit.
import { html, nothing, type TemplateResult } from "lit";
import { Light, store } from "./app.ts";
import type { Diff } from "./diff.ts";
import type { Checks, ConversationView, FileChange, Finding } from "./types.ts";
import { blockedReason } from "./blocked.ts";

const LETTER: Record<FileChange["status"], string> = { added: "A", modified: "M", deleted: "D" };
const TONE: Record<string, string> = { blocker: "error", major: "error", minor: "warn", info: "" };

function proofView(p: ConversationView["proof"], commit: string | undefined): TemplateResult | typeof nothing {
  if (!p) return nothing;
  const tone = (status: string) => (status === "proven" ? "ok" : status === "weak" ? "warn" : "error");
  const proof = (c: NonNullable<ConversationView["proof"]>["criteria"][number]) =>
    c.evidence.map((e) => (e.kind === "gap" ? e.note : `${e.kind} ${e.ref}: ${e.note}`)).join("; ");
  return html`<li class=${p.status === "proven" && p.commit === commit ? "ok" : "warn"}>Proof: ${p.status} at ${p.commit.slice(0, 7)}${p.commit === commit ? "" : ", out of date"}</li>
    ${p.criteria.map((c) => html`<li class=${tone(c.status)}>${c.id} ${c.status}: ${c.text}<div class="review__detail">${proof(c)}</div></li>`)}`;
}

function shotsView(s: ConversationView["shots"]): TemplateResult | typeof nothing {
  if (!s) return nothing;
  const pairs = s.shots
    .filter((x) => x.side === "after")
    .map((after) => ({ after, before: s.shots.find((b) => b.side === "before" && b.page === after.page && b.width === after.width) }));
  const img = (x: { side: string; page: string; width: number; src: string } | undefined, side: string) =>
    x
      ? html`<figure><img src=${x.src} alt=${`${side} ${x.page} at ${x.width}px`} /><figcaption>${side}</figcaption></figure>`
      : html`<figure><figcaption>no ${side} shot</figcaption></figure>`;
  return html`<li class=${s.errors.length > 0 ? "warn" : ""}><details class="shots"><summary>Screenshots at ${s.commit.slice(0, 7)} (${s.shots.length})</summary>
    ${s.errors.map((e) => html`<div class="review__detail">${e}</div>`)}
    ${pairs.map(
      (p) => html`<h4>${p.after.page} at ${p.after.width}px</h4><div class="shots__pair">${img(p.before, "before")}${img(p.after, "after")}</div>
      ${p.after.console.map((line) => html`<div class="review__detail">${line}</div>`)}`,
    )}
  </details></li>`;
}

const reasonGiven = (reason: string) => reason.trim().length > 0;

export class Review extends Light {
  static properties = { thread: { attribute: false } };
  thread?: ConversationView;
  private file = 0;
  private editor?: Diff;
  private loading = false;
  private asked?: string;
  private run?: { thread: string; before?: Checks };
  private reason = "";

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
    if (host && !this.editor && !this.loading) {
      this.loading = true;
      void import("./diff.ts").then(({ createDiff }) => {
        this.loading = false;
        if (!this.isConnected) return;
        this.editor = createDiff(host);
        this.requestUpdate();
      });
    }
    const f = t?.files?.[this.file];
    if (this.editor && f) this.editor.show(f.path, f.oldText, f.newText);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.editor?.dispose();
    this.editor = undefined;
  }

  private finding(f: Finding, files: FileChange[]): TemplateResult {
    const at = files.findIndex((c) => c.path === f.file);
    const where = `${f.file}${f.line ? `:${f.line}` : ""}`;
    const open = () => ((this.file = at), this.requestUpdate());
    return html`<li class=${TONE[f.severity] ?? ""}>${f.severity} ${f.category}: ${f.message} ${at >= 0 ? html`<button class="review__where" type="button" @click=${open}>${where}</button>` : where}${f.fix ? html`<div class="review__detail">Fix: ${f.fix}</div>` : nothing}</li>`;
  }

  render(): TemplateResult {
    const t = this.thread && (store.state.threads[this.thread.id] ?? this.thread);
    const files = t?.files ?? [];
    const c = t?.checks;
    const current = Boolean(c && c.clean !== false && !c.stale);
    const pass = c?.ok === true && current && c.scope !== "related";
    const committed = files.length > 0 && files.every((f) => f.committed);
    const held = !t?.prUrl && (t?.error?.startsWith("Verify found code that already exists") || t?.error?.startsWith("Proof:")) ? t.error : undefined;
    const proofHeld = Boolean(held?.startsWith("Proof:"));
    const anyway = () => t && reasonGiven(this.reason) && store.send({ type: "pr.open", session: t.id, data: { reason: this.reason } });
    const hint = t?.prUrl
      ? "Draft PR opened"
      : held
        ? held
        : !committed
          ? "The agent must commit its changes first"
          : c?.ok && !current
            ? "Checks are out of date, run them again"
            : c?.ok && c.scope === "related"
              ? "Related tests pass. Run all checks before a PR"
              : !pass
                ? "Every check must pass first"
                : "Ready for a draft PR";
    const v = t?.verdict;
    const verdict = !v
      ? nothing
      : html`<li class="${v.verdict === "verified" && v.commit === c?.commit && current ? "ok" : "warn"} ${v.verdict ? "stamp" : ""}">${!v.verdict ? "Verifying" : `Verdict: ${v.verdict}`} at ${v.commit.slice(0, 7)}${v.verdict && (v.commit !== c?.commit || !current) ? ", out of date" : ""}</li>`;
    const running = this.run !== undefined && this.run.thread === t?.id && this.run.before === c;
    const bar = running ? html`<li class="checkbar" role="status">Running checks <span class="checkbar__cells" aria-hidden="true"></span></li>` : nothing;
    const at = c?.commit
      ? html`<li class=${current ? "" : "warn"}>${current ? "At commit" : "Out of date, ran at"} ${c.commit.slice(0, 7)}${c.clean === false ? " with uncommitted changes" : ""}${c.scope === "related" ? ", related tests only" : ""}</li>`
      : nothing;
    return html`<div class="review__top">
        <ul class="list review__files" aria-label="Changed files">
          ${files.length === 0 ? html`<li>No changes yet</li>` : nothing}
          ${files.map(
            (f, i) => html`<li><button type="button" aria-current=${i === this.file} @click=${() => ((this.file = i), this.requestUpdate())}>
            ${LETTER[f.status]} ${f.path} <span class="badge">${f.zone}: ${f.mode}</span>${f.committed ? nothing : html`<span class="warn"> uncommitted</span>`}</button></li>`,
          )}
        </ul>
        <ul class="list review__checks" aria-label="Checks">
          ${bar}
          ${at}
          ${verdict}
          ${(v?.findings ?? []).map((f) => this.finding(f, files))}
          ${proofView(t?.proof, c?.commit)}
          ${shotsView(t?.shots)}
          ${t?.checks && !t.checks.ok && t.checks.results.every((r) => r.ok) ? html`<li class="error">${blockedReason({ ...t, state: "blocked" })}<details><summary>Show details</summary><div class="review__detail">${(t.checks.output ?? "").trim().split("\n").slice(-6).join("\n")}</div></details></li>` : nothing}
          ${t?.checks ? t.checks.results.map((r) => html`<li class=${r.ok ? "ok" : "error"}>${r.ok ? "✓" : "✗"} ${r.name}${r.details.map((d) => html`<div class="review__detail">${d}</div>`)}</li>`) : html`<li>Checks run after each agent turn</li>`}
        </ul>
      </div>
      <div class="diff"></div>
      <div class="composer">
        <button class="button" type="button" @click=${() => this.ask("review.get")}>Refresh</button>
        <button class="button" type="button" @click=${() => ((this.run = t && { thread: t.id, before: c }), this.ask("checks.run"), this.requestUpdate())}>Run all checks</button>
        <button class="button" type="button" ?disabled=${!pass || (v !== undefined && !v.verdict && v.commit === c?.commit)} @click=${() => this.ask("verify.start")}>Verify</button>
        <span class=${held ? "label error" : "label"} role=${held ? "alert" : nothing}>${t?.prUrl ? html`<a href=${t.prUrl} target="_blank" rel="noreferrer">${hint}</a>` : hint}</span>
        <button class="button" type="button" ?disabled=${!pass || !committed || Boolean(t?.prUrl)} @click=${() => this.ask("pr.open")}>Open draft PR</button>
      </div>
      ${
        proofHeld
          ? html`<div class="composer">
            <label class="label" for="proof-reason">Reason to open without proof</label>
            <input id="proof-reason" class="field" .value=${this.reason} @input=${(e: Event) => ((this.reason = (e.target as HTMLInputElement).value), this.requestUpdate())} />
            <button class="button" type="button" ?disabled=${!reasonGiven(this.reason)} @click=${anyway}>Open anyway</button>
          </div>`
          : nothing
      }`;
  }
}

customElements.define("wizard-review", Review);
