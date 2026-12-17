// Factory Wizard app shell: one header bar (it is also the window title bar, with the window buttons on the right),
// the current page (the Desktop with an icon per page, the Workbench with its two columns: lead chat and threads, or a full-width page from pages.ts) and a taskbar at the bottom.
// A setup bar under the header lists tools missing on this computer, and GitHub with a Sign in button while it is not signed in.
// The header also says when approvals wait for you, picks the project (header.ts),
// opens the About window (the event log mode and notes are on the Settings page). The Update button on the taskbar opens the update window (update.ts). Stop all and Resume sit in the menu (brake.ts). Motion starts from motion.ts; the logo smokes while agents work. The boot screen (boot.ts) plays over the app at start, and the screen switches off like an old monitor when the window closes.
// A thread that stopped for good shows the bomb box (bomb.ts) once.
// Lit renders in the light DOM so the global styles apply. All parts read one store fed by the window bridge.
import { html, LitElement, nothing, type TemplateResult } from "lit";
import logo from "../../brand/logo/twin-stacks.svg";
import { githubText, Store, type Bridge } from "./state.ts";
import { npxBroken, repairItem, setupItem } from "./tools.ts";
import { announce, waiting, watch } from "./attention.ts";
import { aboutWindow } from "./about.ts";
import { brakeBar } from "./brake.ts";
import { explain, projectPicker } from "./header.ts";
import { captionButtons } from "./caption.ts";
import { todayBody } from "./welcome.ts";
import { closeDelay, motionOn, smokeLevel, startMotion } from "./motion.ts";
import { Boot, BOOTED, bootView, LINE_MS, PROBES, QUIT_MS } from "./boot.ts";
import { bombBox, bombFor, type Bomb } from "./bomb.ts";
import { LOADS, pageBody } from "./pages.ts";
import type { StoreState } from "./store.ts";
import { close, focusAfter, go, loadIcons, loadNav, move, moveIn, pageKey, saveIcons, saveNav, PAGES, type Nav } from "./desktop.ts";
import { homeView, type Desk, type IconMenu } from "./home.ts";
import { taskbar, type Bar, type Menu } from "./taskbar.ts";
import { aboutLine, updateButton, updateWindow } from "./update.ts";

export const store = new Store((globalThis as { wizard?: Bridge }).wizard);
watch(
  () => store.state,
  (listener) => store.subscribe(listener),
);

type Body = TemplateResult | TemplateResult[] | typeof nothing;

export function win(title: string, body: Body, cls = "", active = true, tools: Body = nothing): TemplateResult {
  return html`<section class="window ${active ? "" : "window--inactive"} ${cls}" aria-label=${title}>
    <header class="window__title"><img src=${logo} width="18" height="18" alt="" /><h2 tabindex="-1">${title}</h2>${tools}</header>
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

function githubLine(state: typeof store.state): TemplateResult | typeof nothing {
  const g = state.github;
  if (!g?.installed || g.signedIn) return nothing;
  const waiting = state.signingIn === "github";
  return html`<li><b>GitHub:</b> ${waiting ? "Finish signing in in the window that opened." : githubText(g)}
    <button class="button" type="button" ?disabled=${waiting} @click=${() => store.send({ type: "github.signin" })}>Sign in to GitHub</button></li>`;
}

function setupBar(state: typeof store.state): TemplateResult | typeof nothing {
  const missing = (state.setup ?? []).filter((item) => !item.ok);
  const github = githubLine(state);
  const broken = npxBroken(state.agents);
  if (missing.length === 0 && github === nothing && !broken) return nothing;
  const again = () => ["setup.get", "github.get"].forEach((type) => store.send({ type }));
  return html`<aside class="setup" aria-label="Setup">
    <strong>Missing on this computer</strong>
    <ul>${missing.map((item) => setupItem(item, store.send.bind(store)))}${github}${broken ? repairItem(store.send.bind(store)) : nothing}</ul>
    <button class="button" type="button" @click=${again}>Check again</button>
  </aside>`;
}

export class WizardApp extends Light {
  private about = false;
  private updating = false;
  private later?: string;
  private nav: Nav = loadNav();
  private closing?: string;
  private menu?: Menu;
  private icons = loadIcons();
  private iconMenu?: IconMenu;
  private shop: StoreState = { query: "", shelf: "All" };
  private boot = new Boot(true, false, 0);
  private bootTimer?: ReturnType<typeof setInterval>;
  private onSkip = (): void => this.boot.skip(Date.now());
  private quitting = false;
  private seen = new Set<string>();
  private onKey = (e: KeyboardEvent): void => {
    const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]") !== null;
    const id = this.about || this.updating ? undefined : pageKey(e.key, e.ctrlKey || e.metaKey, typing, this.icons);
    if (id === undefined || (id === "desktop" && this.nav.current === "desktop")) return;
    e.preventDefault();
    this.show(id);
  };

  connectedCallback(): void {
    super.connectedCallback();
    startMotion();
    this.startBoot();
    store.send({ type: "factory.get" });
    store.send({ type: "factory.brake.get" });
    store.send({ type: "update.get" });
    store.send({ type: "install.get" });
    for (const type of LOADS[this.nav.current] ?? []) store.send({ type });
    addEventListener("keydown", this.onKey);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    removeEventListener("keydown", this.onKey);
    this.endBoot();
  }

  private startBoot(): void {
    this.boot = new Boot(globalThis.localStorage?.getItem(BOOTED) === "1", motionOn(), Date.now());
    if (this.boot.phase === "done") return;
    if (this.boot.probe) for (const type of PROBES) store.send({ type });
    addEventListener("pointerdown", this.onSkip, true);
    addEventListener("keydown", this.onSkip, true);
    this.bootTimer = setInterval(() => {
      this.boot.step(store.state, Date.now());
      if (this.boot.phase === "done") this.endBoot();
      this.requestUpdate();
    }, LINE_MS);
  }

  private endBoot(): void {
    clearInterval(this.bootTimer);
    removeEventListener("pointerdown", this.onSkip, true);
    removeEventListener("keydown", this.onSkip, true);
    if (this.boot.phase === "done") globalThis.localStorage?.setItem(BOOTED, "1");
  }

  protected updated(): void {
    if (!store.state.closing || this.quitting) return;
    this.quitting = true;
    setTimeout(() => store.send({ type: "window.close" }), motionOn() ? QUIT_MS : 0);
  }

  private bomb(b: Bomb | undefined): TemplateResult | typeof nothing {
    if (!b) return nothing;
    const dismiss = () => (this.seen.add(b.key), this.requestUpdate());
    return bombBox(b, () => (dismiss(), this.show("workbench"), store.send({ type: "select", session: b.id })), dismiss);
  }

  show(id: string): void {
    const from = this.nav.current;
    for (const type of LOADS[id] ?? []) store.send({ type });
    this.nav = go(this.nav, id);
    saveNav(this.nav);
    this.requestUpdate();
    this.refocus(from);
  }

  private refocus(from: string): void {
    void this.updateComplete.then(() => {
      const now = document.activeElement;
      if (now && now !== document.body && now.isConnected) return;
      const target = focusAfter(from, this.nav.current);
      if (target) this.querySelector<HTMLElement>(target)?.focus();
    });
  }

  private desk(): Desk {
    return {
      order: this.icons,
      open: (id) => this.show(id),
      move: (id, to) => ((this.icons = moveIn(this.icons, id, to)), saveIcons(this.icons), this.requestUpdate(), this.updateComplete),
      menu: this.iconMenu,
      showMenu: (menu) => ((this.iconMenu = menu), this.requestUpdate(), this.updateComplete),
    };
  }

  private bar(): Bar {
    return {
      open: (id) => this.show(id),
      move: (id, to) => this.arrange(move(this.nav, id, to)),
      remove: (id) => this.shut(id),
      menu: this.menu,
      showMenu: (menu) => ((this.menu = menu), this.requestUpdate(), this.updateComplete),
    };
  }

  arrange(nav: Nav): Promise<boolean> {
    this.nav = nav;
    saveNav(nav);
    this.requestUpdate();
    return this.updateComplete;
  }

  shut(id: string): void {
    this.closing = id;
    this.requestUpdate();
    setTimeout(() => {
      this.closing = undefined;
      this.nav = close(this.nav, id);
      saveNav(this.nav);
      this.requestUpdate();
      this.refocus(id);
    }, closeDelay());
  }

  page(state: typeof store.state): TemplateResult {
    const openThread = (id?: string) => (this.show("workbench"), id && store.send({ type: "select", session: id }));
    if (this.nav.current === "desktop")
      return homeView(
        this.desk(),
        win(
          "Today",
          todayBody(state, openThread, (page) => this.show(page)),
          "home__today",
        ),
      );
    const id = this.nav.current;
    const name = PAGES.find((p) => p.id === id)?.name ?? id;
    const body = pageBody(id, { state, shop: this.shop, setShop: (next) => ((this.shop = next), this.requestUpdate()), send: (e) => store.send(e) });
    const shut = html`<button type="button" class="button" aria-label="Close ${name}" @click=${() => this.shut(id)}>X</button>`;
    if (body) return html`<main class="page page--${id} ${this.closing === id ? "page--closing" : ""}">${win(name, body, "", true, shut)}</main>`;
    return html`<main class="desktop ${state.selected && state.threads[state.selected] ? "desktop--thread" : ""}">
        <wizard-lead class="lead"></wizard-lead>
        <wizard-threads class="threads"></wizard-threads>
      </main>`;
  }

  render(): TemplateResult {
    const state = store.state;
    const mac = navigator.userAgent.includes("Mac");
    const need = waiting(state);
    return html`<div class="wizard ${state.closing ? "wizard--off" : ""}">
      <header class="appbar ${mac ? "appbar--mac" : ""}">
        <h1 class="appbar__brand ${state.stopped ? "appbar__brand--off" : ""}"><span class="smoke" data-smoke=${smokeLevel(state)}><img src=${logo} width="36" height="36" alt="" /></span>FACTORY WIZARD</h1>
        ${projectPicker(state, (name) => store.apply({ type: "project", data: { name } }))}
        ${state.error ? html`<span class="error">${explain(state.error)}</span>` : nothing}
        ${
          need.count > 0
            ? html`<button type="button" class="appbar__waiting" title=${need.text}
          @click=${() => (this.show("workbench"), need.thread && store.send({ type: "select", session: need.thread }))}>Waiting for you: ${need.count}</button>`
            : nothing
        }
        <nav class="appbar__menu" aria-label="Menu">
          ${brakeBar(state, (e) => store.send(e))}
          <button type="button" class="appbar__item" @click=${() => location.reload()}>Reload</button>
          <button type="button" class="appbar__item" @click=${() => void this.showAbout(true)}>About</button>
        </nav>
        ${captionButtons(mac, (e) => store.send(e))}
      </header>
      ${setupBar(state)}
      ${this.page(state)}
      ${taskbar(
        this.nav,
        this.bar(),
        need.count > 0,
        state.connected,
        updateButton(state.update, this.later, () => this.showUpdate(true), state.install),
      )}
      <p class="sr-only wizard__announce" role="status">${announce(need)}</p>
      ${this.about ? aboutWindow(() => this.showAbout(false), aboutLine(state.update)) : nothing}
      ${
        this.updating
          ? updateWindow(
              state.update,
              this.later,
              (later) => this.showUpdate(false, later),
              (e) => store.send(e),
              state.install,
            )
          : nothing
      }
      ${this.bomb(bombFor(state, this.seen, this.nav.current === "workbench" ? state.selected : undefined))}
      ${bootView(this.boot, state)}
    </div>`;
  }

  private async showUpdate(open: boolean, later?: string): Promise<void> {
    this.updating = open;
    this.later = later ?? this.later;
    this.requestUpdate();
    await this.updateComplete;
    if (open) this.querySelector<HTMLElement>(".update .button")?.focus();
    else this.querySelector<HTMLElement>(".taskbar__item--update")?.focus();
  }

  private async showAbout(open: boolean): Promise<void> {
    this.about = open;
    this.requestUpdate();
    await this.updateComplete;
    if (open) this.querySelector<HTMLElement>(".about button")?.focus();
  }
}

customElements.define("wizard-app", WizardApp);
