// Night shift for the Wizard: between start and end time it starts threads for issues Classify marked ready, but only when every zone
// the issue touches is in auto mode (ADR-0005), and at most max_issues a night. Nobody is at the desk, so every permission question is
// denied and logged as permission.parked for the morning, and a thread that finishes gets all checks and then Verify. Threads stop before
// a pull request: a person opens it in the morning. At the end time running turns are cancelled and the PC may sleep again. Off by default.
// While the shift runs, or ready issues wait for tonight (looked up every 15 minutes), it counts as busy, so idle sign-out waits for it.
// The morning report reads the last night back from the log: each thread's issue, state, checks, verdict, cost and parked questions.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import type { FactoryEvent } from "../../src/events/history.ts";
import { readLogs } from "../../src/events/export.ts";
import type { DeskEvent, Hub } from "./hub.ts";
import type { Log } from "./log.ts";
import { modeOf, type Mode, type Zone } from "./gate.ts";

export interface NightConfig {
  enabled: boolean;
  start: string;
  end: string;
  maxIssues: number;
}

export interface NightIssue {
  number: number;
  title: string;
  labels: { name: string }[];
}

export interface NightDeps {
  issues(): Promise<NightIssue[]>;
  events(): FactoryEvent[];
  modes(): Record<string, Mode>;
  readyLabel: string;
  start(prompt: string): Promise<string>;
  answer(session: string, request: string): void;
  check(session: string): Promise<{ ok: boolean }>;
  verify(session: string): Promise<string>;
  cancel(session: string): Promise<void>;
  keepAwake(): () => void;
  log: Log;
}

export const DEFAULT_NIGHT: NightConfig = { enabled: false, start: "22:00", end: "06:00", maxIssues: 3 };
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function readNight(raw: unknown): NightConfig {
  const r = (raw ?? {}) as Record<string, unknown>;
  const night = { ...DEFAULT_NIGHT, enabled: r.enabled === true, ...(r.start ? { start: String(r.start) } : {}), ...(r.end ? { end: String(r.end) } : {}) };
  if (!TIME.test(night.start) || !TIME.test(night.end)) throw new Error("night_shift start and end in factory/wizard.yaml are times like 22:00");
  return { ...night, maxIssues: Number(r.max_issues ?? DEFAULT_NIGHT.maxIssues) };
}

export function inWindow(now: Date, start: string, end: string): boolean {
  const minute = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const m = now.getHours() * 60 + now.getMinutes();
  return minute(start) <= minute(end) ? m >= minute(start) && m < minute(end) : m >= minute(start) || m < minute(end);
}

export function readModes(repo: string): Record<string, Mode> {
  const path = join(repo, "factory/autonomy.yaml");
  const zones = existsSync(path) ? ((parse(readFileSync(path, "utf8")) ?? {}).zones ?? []) : [];
  return Object.fromEntries((zones as Zone[]).map((z) => [z.name, modeOf(z)]));
}

export function pickIssues(issues: NightIssue[], deps: Pick<NightDeps, "events" | "modes" | "readyLabel">, config: NightConfig) {
  const zones = new Map<number, string[]>();
  for (const e of deps.events().filter((x) => x.type === "issue.classified")) {
    const d = e.data as { issue: number; verdict: string; zones?: string[] };
    if (d.verdict === "ready") zones.set(d.issue, d.zones ?? []);
  }
  const modes = deps.modes();
  const picked: NightIssue[] = [];
  const skipped: { issue: number; reason: string }[] = [];
  for (const issue of issues.filter((i) => i.labels.some((l) => l.name === deps.readyLabel))) {
    const touched = zones.get(issue.number) ?? [];
    const manual = touched.find((z) => modes[z] !== "auto");
    const reason =
      touched.length === 0
        ? "Classify named no zones"
        : manual
          ? `zone ${manual} is ${modes[manual] ?? "unknown"}, not auto`
          : picked.length >= config.maxIssues
            ? `limit of ${config.maxIssues} a night`
            : "";
    if (reason) skipped.push({ issue: issue.number, reason });
    else picked.push(issue);
  }
  return { picked, skipped };
}

export const nightPrompt = (issue: NightIssue) =>
  [
    `Work on issue #${issue.number}: ${issue.title}`,
    "",
    "This is a night shift run: nobody is at the desk until morning. Follow AGENTS.md and commit your work on this branch in small commits.",
    "Do not push or open a pull request. If something needs a person, say so in your last message and stop.",
  ].join("\n");

export class NightShift {
  private running = false;
  private readonly threads = new Set<string>();
  private readonly checked = new Set<string>();
  private wake?: () => void;
  private waiting = 0;
  private looked = 0;

  constructor(
    private readonly config: NightConfig,
    private readonly deps: NightDeps,
    private readonly now = () => new Date(),
  ) {}

  async tick(): Promise<void> {
    const inside = this.config.enabled && inWindow(this.now(), this.config.start, this.config.end);
    if (inside && !this.running) await this.begin();
    else if (!inside && this.running) await this.finish();
    else if (!inside && this.config.enabled && this.now().getTime() - this.looked >= 15 * 60_000) await this.look();
  }

  busy(): boolean {
    return this.running || this.waiting > 0;
  }

  private async look(): Promise<void> {
    this.looked = this.now().getTime();
    this.waiting = pickIssues(await this.deps.issues().catch(() => []), this.deps, this.config).picked.length;
  }

  onEvent(e: DeskEvent): void {
    if (!e.session || !this.threads.has(e.session)) return;
    const d = (e.data ?? {}) as { id?: string; toolCall?: { title?: string }; state?: string };
    if (e.type === "permission.request" && d.id) {
      this.deps.log(e.session, "permission.parked", { id: d.id, title: d.toolCall?.title ?? "" });
      this.deps.answer(e.session, d.id);
    }
    if (e.type === "thread.state" && d.state === "idle" && !this.checked.has(e.session)) {
      this.checked.add(e.session);
      const id = e.session;
      void this.deps
        .check(id)
        .then((run) => (run.ok ? this.deps.verify(id) : undefined))
        .catch((err: Error) => this.deps.log(id, "night.skipped", { reason: err.message }));
    }
  }

  private async begin(): Promise<void> {
    this.running = true;
    this.waiting = 0;
    const { picked, skipped } = pickIssues(await this.deps.issues().catch(() => []), this.deps, this.config);
    this.deps.log("night", "night.started", { issues: picked.map((i) => i.number), skipped });
    this.wake = this.deps.keepAwake();
    for (const issue of picked) {
      try {
        this.threads.add(await this.deps.start(nightPrompt(issue)));
      } catch (err) {
        this.deps.log("night", "night.skipped", { issue: issue.number, reason: (err as Error).message });
      }
    }
  }

  private async finish(): Promise<void> {
    this.running = false;
    const threads = [...this.threads];
    this.threads.clear();
    this.checked.clear();
    await Promise.all(threads.map((id) => this.deps.cancel(id).catch(() => undefined)));
    this.deps.log("night", "night.finished", { threads });
    this.wake?.();
  }
}

interface MorningThread {
  session: string;
  issue: number;
  state: string;
  checks?: { ok: boolean; commit: string };
  verdict?: string;
  tokens: number;
  minutes: number;
  parked: string[];
}

export interface MorningReport {
  at: string;
  finished: boolean;
  skipped: { issue: number; reason: string }[];
  threads: MorningThread[];
}

const NIGHT_PROMPT = /^Work on issue #(\d+):[\s\S]*night shift run/;

export function morningReport(events: FactoryEvent[]): MorningReport | undefined {
  const sorted = [...events].sort((a, b) => a.at.localeCompare(b.at));
  const start = sorted.filter((e) => e.type === "night.started").at(-1);
  if (!start) return undefined;
  const night = sorted.slice(sorted.indexOf(start));
  const data = (e: FactoryEvent) => (e.data ?? {}) as Record<string, unknown>;
  const threads = night
    .filter((e) => e.type === "session.started" && NIGHT_PROMPT.test(String(data(e).prompt)))
    .map((e): MorningThread => {
      const mine = night.filter((x) => x.session === e.session);
      const last = (type: string) => mine.filter((x) => x.type === type).at(-1);
      const usage = mine.filter((x) => x.type === "agent.usage");
      const checks = last("checks");
      return {
        session: e.session,
        issue: Number(NIGHT_PROMPT.exec(String(data(e).prompt))![1]),
        state: String(data(last("thread.state") ?? e).state ?? "working"),
        checks: checks ? { ok: data(checks).ok === true, commit: String(data(checks).commit ?? "") } : undefined,
        verdict: last("verify.verdict") ? String(data(last("verify.verdict")!).verdict) : undefined,
        tokens: usage.reduce((sum, x) => sum + Number((data(x).tokens as { total?: number } | undefined)?.total ?? 0), 0),
        minutes: Math.round(usage.reduce((sum, x) => sum + Number(data(x).seconds ?? 0), 0) / 60),
        parked: mine.filter((x) => x.type === "permission.parked").map((x) => String(data(x).title)),
      };
    });
  return { at: start.at, finished: night.some((e) => e.type === "night.finished"), skipped: (data(start).skipped ?? []) as MorningReport["skipped"], threads };
}

export function registerMorning(hub: Hub, repo: string): void {
  hub.on("morning.get", (_e, reply) => reply({ type: "morning", data: morningReport(readLogs(repo)) ?? null }));
}
