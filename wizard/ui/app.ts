// Factory Wizard app shell: three columns (projects, lead chat, threads) and the start bar.
// Lit renders in the light DOM so the global styles apply. All parts read one store fed by the window bridge.
import { html, LitElement, nothing, type TemplateResult } from "lit";
import logo from "../../brand/logo/twin-stacks.svg";
import { Store, type Bridge } from "./state.ts";

export const store = new Store((globalThis as { wizard?: Bridge }).wizard);

export function win(title: string, body: TemplateResult | TemplateResult[] | typeof nothing, cls = "", active = true): TemplateResult {
  return html`<section class="window ${active ? "" : "window--inactive"} ${cls}" aria-label=${title}>
    <header class="window__title"><img src=${logo} width="18" height="18" alt="" /><h2>${title}</h2></header>
    <div class="window__body">${body}</div>
  </section>`;
}

export class Light extends LitElement {
  private unsubscribe?: () => void;

  protected createRenderRoot(): HTMLElement {
    return this;
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.unsubscribe = store.subscribe(() => this.requestUpdate());
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.unsubscribe?.();
  }
}

export class WizardApp extends Light {
  private now = new Date();
  private timer?: ReturnType<typeof setInterval>;

  connectedCallback(): void {
    super.connectedCallback();
    this.timer = setInterval(() => ((this.now = new Date()), this.requestUpdate()), 30_000);
    store.send({ type: "factory.get" });
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    clearInterval(this.timer);
  }

  render(): TemplateResult {
    const state = store.state;
    return html`<div class="wizard">
      <main class="desktop">
        <wizard-projects class="projects"></wizard-projects>
        <wizard-lead class="lead"></wizard-lead>
        <wizard-threads class="threads"></wizard-threads>
        <wizard-thread class="thread"></wizard-thread>
      </main>
      <footer class="startbar">
        <span class="startbar__brand"><img src=${logo} width="36" height="36" alt="Factory Wizard" />FACTORY WIZARD</span>
        <span class="label">${state.project ? `${state.project} · ` : ""}${state.repo}</span>
        ${state.error ? html`<span class="error">${state.error}</span>` : nothing}
        <span class="startbar__status">
          <span class=${state.connected ? "ok" : "error"}>${state.connected ? "● online" : "● offline"}</span> ${this.now.toTimeString().slice(0, 5)}
        </span>
      </footer>
    </div>`;
  }
}

customElements.define("wizard-app", WizardApp);
