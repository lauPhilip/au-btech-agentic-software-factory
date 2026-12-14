// Boot screen for Factory Wizard: an old computer start-up in green text, one line per part the Wizard really loads (repo, setup, rules,
// connectors, and on the first launch also agents and GitHub), with what it found. A part that needs you shows amber, with the fix under it.
// The first launch plays it in full and saves wizard.booted; later starts show one short line, or the full lines if loading takes over SHORT_MS.
// With motion off or reduced, the first launch shows the same lines still and later starts show nothing. Any key or click skips it; it never blocks a click.
// It closes once every line is in, or after MAX_MS. Closing the window plays the mirror, a QUIT_MS switch-off, when motion is on. See specs/motion/proposal.md.
import { html, nothing, type TemplateResult } from "lit";
import { agentReady } from "./state.ts";
import type { State } from "./types.ts";

const logo = new URL("../../brand/logo/twin-stacks.svg", import.meta.url).href;

export type Phase = "full" | "short" | "done";
export type Mark = "wait" | "ok" | "warn";

export interface BootLine {
  name: string;
  mark: Mark;
  value: string;
  fix?: string;
}

export const BOOTED = "wizard.booted";
export const LINE_MS = 80;
export const SHORT_MS = 1000;
export const HOLD_MS = 400;
export const FOLD_MS = 160;
export const MAX_MS = 6000;
export const QUIT_MS = 360;
export const PROBES = ["agents.get", "models.get", "github.get"];

const ok = (value: string) => ({ mark: "ok" as const, value });
const warn = (value: string, fix: string) => ({ mark: "warn" as const, value, fix });
const wait = { mark: "wait" as const, value: "" };

function agentsLine(s: State): Omit<BootLine, "name"> {
  if (!s.agents || s.agents.some((a) => a.state === "checking")) return wait;
  const ready = s.agents.filter((a) => agentReady(a, s.models)).length;
  return ready > 0 ? ok(`${ready} READY`) : warn("NONE READY", "Set up an agent on the Agents page.");
}

function githubLine(s: State): Omit<BootLine, "name"> {
  if (!s.github) return wait;
  if (s.github.signedIn) return ok("SIGNED IN");
  return s.github.installed ? warn("NOT SIGNED IN", "Sign in from the setup bar.") : warn("NOT FOUND", "Install the GitHub CLI from cli.github.com.");
}

export function bootLines(s: State, probe: boolean): BootLine[] {
  const missing = (s.setup ?? []).filter((i) => !i.ok).length;
  const zones = s.factory?.autonomy?.zones.length ?? 0;
  const lines: BootLine[] = [
    { name: "OPENING REPO", ...(s.repo ? ok(s.repo.split(/[\\/]/).filter(Boolean).pop() ?? s.repo) : wait) },
    { name: "CHECKING SETUP", ...(!s.setup ? wait : missing ? warn(`${missing} MISSING`, "See the setup bar under the header.") : ok("OK")) },
    { name: "READING RULES", ...(s.factory ? ok(`${zones} ZONES`) : wait) },
    { name: "LOADING CONNECTORS", ...(s.factory ? ok(`${s.factory.connectors.length} FOUND`) : wait) },
  ];
  if (!probe) return lines;
  return [...lines, { name: "FINDING AGENTS", ...agentsLine(s) }, { name: "GITHUB", ...githubLine(s) }];
}

export function firstPhase(booted: boolean, on: boolean): Phase {
  if (!booted) return "full";
  return on ? "short" : "done";
}

export function lineText(line: BootLine): string {
  return `${line.name} ${".".repeat(Math.max(2, 22 - line.name.length))} ${line.value}`;
}

export class Boot {
  phase: Phase;
  shown = 0;
  probe: boolean;
  folded?: number;
  private readonly start: number;
  private all?: number;

  constructor(booted: boolean, readonly on: boolean, now: number) {
    this.phase = firstPhase(booted, on);
    this.probe = this.phase === "full";
    this.start = now;
  }

  get ready(): boolean {
    return this.all !== undefined;
  }

  skip(now: number): void {
    if (this.phase === "done" || this.folded !== undefined) return;
    this.fold(now);
  }

  step(s: State, now: number): void {
    if (this.phase === "done") return;
    if (this.folded !== undefined) {
      if (now - this.folded >= FOLD_MS) this.phase = "done";
      return;
    }
    if (now - this.start >= MAX_MS) return this.fold(now);
    if (this.phase === "short") {
      if (s.repo) return this.fold(now);
      if (now - this.start >= SHORT_MS) this.phase = "full";
      return;
    }
    const lines = bootLines(s, this.probe);
    const done = lines.findIndex((l) => l.mark === "wait");
    const top = done === -1 ? lines.length : done;
    this.shown = this.on ? Math.min(top, this.shown + 1) : top;
    if (this.shown === lines.length && this.all === undefined) this.all = now;
    if (this.all !== undefined && now - this.all >= HOLD_MS) this.fold(now);
  }

  private fold(now: number): void {
    this.folded = now;
    if (!this.on) this.phase = "done";
  }
}

function line(l: BootLine): TemplateResult {
  if (l.mark === "ok") return html`<span>${lineText(l)}</span>\n`;
  return html`<span class="boot__warn">${lineText(l)}</span>\n<span class="boot__fix">  ${l.fix}</span>\n`;
}

export function bootView(boot: Boot, s: State): TemplateResult | typeof nothing {
  if (boot.phase === "done") return nothing;
  const lines = bootLines(s, boot.probe).slice(0, boot.shown);
  const text = boot.phase === "short"
    ? html`FACTORY WIZARD READY `
    : html`FACTORY WIZARD STARTING\n\n${lines.map(line)}${boot.ready ? html`\nREADY.` : nothing}`;
  return html`<div class="boot ${boot.folded !== undefined ? "boot--off" : ""}" aria-hidden="true">
    <img class="boot__logo" src=${logo} width="48" height="48" alt="" />
    <pre class="boot__text">${text}${boot.ready ? nothing : html`<span class="boot__caret"></span>`}</pre>
    <p class="boot__hint">Press any key to skip</p>
  </div>`;
}
