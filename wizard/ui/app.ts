// Factory Wizard app shell: one header bar (it is also the window title bar, with the window buttons on the right)
// above three columns (projects, lead chat, threads).
// Lit renders in the light DOM so the global styles apply. All parts read one store fed by the window bridge.
import { html, LitElement, nothing, type TemplateResult } from "lit";
import logo from "../../brand/logo/twin-stacks.svg";
import { Store, type Bridge } from "./state.ts";

export const store = new Store((globalThis as { wizard?: Bridge }).wizard);

type Body = TemplateResult | TemplateResult[] | typeof nothing;

export function win(title: string, body: Body, cls = "", active = true, tools: Body = nothing): TemplateResult {
  return html`<section class="window ${active ? "" : "window--inactive"} ${cls}" aria-label=${title}>
    <header class="window__title"><img src=${logo} width="18" height="18" alt="" /><h2>${title}</h2>${tools}</header>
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

const SIGN_IN = "Sign in first: run `claude` and type /login, or set ANTHROPIC_API_KEY. Then restart the Wizard.";

export function explain(error: string): string {
  return /auth/i.test(error) ? `${error}. ${SIGN_IN}` : error;
}

export class WizardApp extends Light {
  connectedCallback(): void {
    super.connectedCallback();
    store.send({ type: "factory.get" });
  }

  render(): TemplateResult {
    const state = store.state;
    const mac = navigator.userAgent.includes("Mac");
    const projects = () => (document.querySelector("wizard-projects") as { toggle?: () => void } | null)?.toggle?.();
    return html`<div class="wizard">
      <header class="appbar ${mac ? "appbar--mac" : ""}">
        <span class="appbar__brand"><img src=${logo} width="36" height="36" alt="Factory Wizard" />FACTORY WIZARD</span>
        <span class="label">${state.project ? `${state.project} · ` : ""}${state.repo}</span>
        ${state.error ? html`<span class="error">${explain(state.error)}</span>` : nothing}
        <nav class="appbar__menu" aria-label="Menu">
          <button type="button" class="appbar__item" @click=${projects}>Projects</button>
          <button type="button" class="appbar__item" @click=${() => location.reload()}>Reload</button>
        </nav>
        <span class="appbar__status"><span class=${state.connected ? "ok" : "error"}>${state.connected ? "● online" : "● offline"}</span></span>
      </header>
      <main class="desktop">
        <wizard-projects class="projects"></wizard-projects>
        <wizard-lead class="lead"></wizard-lead>
        <wizard-threads class="threads"></wizard-threads>
        <wizard-thread class="thread"></wizard-thread>
      </main>
    </div>`;
  }
}

customElements.define("wizard-app", WizardApp);
