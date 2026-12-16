// Tool jobs in the Wizard (ADR-0008): a trigger with on: every and then: tool calls one connector tool every few minutes, with no agent.
// Every minute the runner looks for jobs that are due; a job is due on the first look after the Wizard opens, then every `minutes`.
// Each run goes through the job gate (job-gate.ts) first: a refused run logs job.refused and never starts the connector. Otherwise the
// connector starts as it would for an agent (secrets, host proxy), the tool is called once, and the connector stops. The run logs job.ran
// or job.failed, and the last result goes to .factory/jobs/<job>.json. Three fails in a row pause the job until a run by a person works.
// After each run, `after` gets the outcome, so a job with `issue:` can open a GitHub issue (job-issues.ts).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { Log } from "./log.ts";
import type { Trigger } from "./triggers.ts";
import { jobGate, jobTarget, type JobTarget } from "./job-gate.ts";
import { projectServers, type StdioServer } from "./connectors.ts";
import type { HostProxy } from "./proxy.ts";
import { JobIssues, issueFile, type JobOutcome } from "./job-issues.ts";
import { ghIn } from "./classify.ts";
import { stopFileReason } from "./stop.ts";

export interface JobResult {
  text: string;
  isError: boolean;
}

export interface JobDeps {
  triggers(): Trigger[];
  target(tool: string): JobTarget | string;
  call(target: JobTarget, args: Record<string, unknown>): Promise<JobResult>;
  save(job: string, record: object): void;
  log: Log;
  after?(job: Trigger, outcome: JobOutcome): Promise<void>;
}

const MAX_FAILS = 3;
const KEEP = 20_000;
const isJob = (t: Trigger) => t.on === "every" && t.then === "tool";

export class JobRunner {
  private readonly last = new Map<string, number>();
  private readonly fails = new Map<string, number>();
  private readonly running = new Set<string>();

  constructor(
    private readonly deps: JobDeps,
    private readonly clock = () => Date.now(),
  ) {}

  paused(name: string): boolean {
    return (this.fails.get(name) ?? 0) >= MAX_FAILS;
  }

  busy(): boolean {
    return this.running.size > 0;
  }

  async tick(): Promise<void> {
    const due = this.deps.triggers().filter((t) => isJob(t) && t.enabled && !this.paused(t.name) && this.due(t));
    for (const job of due) await this.run(job, "schedule");
  }

  private due(job: Trigger): boolean {
    const last = this.last.get(job.name);
    return last === undefined || this.clock() - last >= (job.minutes ?? 60) * 60_000;
  }

  async runNow(name: string): Promise<void> {
    const job = this.deps.triggers().find((t) => isJob(t) && t.name === name);
    if (!job) throw new Error(`no tool job named "${name}"`);
    await this.run(job, "person");
  }

  private async run(job: Trigger, by: "schedule" | "person"): Promise<void> {
    if (this.running.has(job.name)) return;
    this.running.add(job.name);
    this.last.set(job.name, this.clock());
    const who = by === "person" ? { actor: "human" as const, source: "run now" } : { actor: "wizard" as const, source: "schedule" };
    const base = { job: job.name, tool: job.tool, by };
    try {
      const target = this.deps.target(String(job.tool));
      const refused = typeof target === "string" ? target : jobGate(target);
      if (refused || typeof target === "string") return this.deps.log("jobs", "job.refused", { ...base, reason: refused }, who);
      const t0 = this.clock();
      const result = await this.deps.call(target, job.args ?? {}).catch((err: Error) => ({ text: err.message, isError: true }));
      const record = { ...base, class: target.cls, at: new Date(t0).toISOString(), ms: this.clock() - t0, ok: !result.isError };
      this.deps.save(job.name, { ...record, text: result.text.slice(0, KEEP) });
      const fails = result.isError ? (this.fails.get(job.name) ?? 0) + 1 : 0;
      if (fails) this.fails.set(job.name, fails);
      else this.fails.delete(job.name);
      if (!fails) this.deps.log("jobs", "job.ran", { ...record, chars: result.text.length }, who);
      else this.deps.log("jobs", "job.failed", { ...record, reason: result.text.slice(0, 300), fails }, who);
      if (fails === MAX_FAILS) this.deps.log("jobs", "job.paused", { job: job.name, reason: `${MAX_FAILS} fails in a row` }, who);
      await this.deps.after?.(job, { ok: !fails, text: result.text, fails, paused: fails === MAX_FAILS });
    } finally {
      this.running.delete(job.name);
    }
  }
}

export async function callTool(server: StdioServer, tool: string, args: Record<string, unknown>, cwd: string, timeoutMs = 120_000): Promise<JobResult> {
  const env = { ...getDefaultEnvironment(), ...Object.fromEntries(server.env.map((e) => [e.name, e.value])) };
  const transport = new StdioClientTransport({ command: server.command, args: server.args, env, cwd, stderr: "pipe" });
  const client = new Client({ name: "factory-jobs", version: "0.1.0" });
  try {
    await client.connect(transport, { timeout: timeoutMs });
    const result = (await client.callTool({ name: tool, arguments: args }, undefined, { timeout: timeoutMs })) as {
      isError?: boolean;
      content: { type: string; text?: string }[];
    };
    return { text: result.content.map((c) => c.text ?? "").join("\n"), isError: result.isError === true };
  } finally {
    await client.close();
  }
}

export function saveJob(repo: string): (job: string, record: object) => void {
  const dir = join(repo, ".factory/jobs");
  return (job, record) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${job.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.json`), `${JSON.stringify(record, null, 2)}\n`);
  };
}

export function repoJobs(repo: string, triggers: () => Trigger[], vault: Parameters<typeof projectServers>[2], proxy: Promise<HostProxy>, log: Log): JobRunner {
  const secrets = new Set<string>();
  const call = async (t: JobTarget, args: Record<string, unknown>) => {
    const [server] = projectServers(repo, { connectors: [t.connector.name] }, vault, await proxy);
    for (const e of server?.env ?? []) secrets.add(e.value);
    return server ? callTool(server, t.tool, args, repo) : { text: `no connector module "${t.connector.name}"`, isError: true };
  };
  const issues = new JobIssues({
    gh: ghIn(repo),
    stopped: () => stopFileReason(repo),
    secrets: () => [...secrets],
    ...issueFile(repo),
    now: () => new Date(),
    log,
  });
  const after = (job: Trigger, o: JobOutcome) => issues.after(job, o);
  return new JobRunner({ triggers, target: (tool) => jobTarget(repo, tool), call, save: saveJob(repo), log, after });
}
