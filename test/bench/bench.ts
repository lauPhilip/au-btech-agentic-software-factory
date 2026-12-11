// Speed benchmark for the factory: times the paths people wait on, so a speed PR can show before and after numbers (see specs/speed/proposal.md).
// Usage: npm run bench -- [cli] [checks] [app] [agent] [--runs 3]. With no names it runs cli, checks and app. "agent" starts the default agent
// profile from factory/wizard.yaml over ACP and times its answer to initialize; it may download the agent first. Prints the median of each step.
import { spawn, spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { readConfig } from "../../wizard/server/sessions.ts";
import { runChecks } from "../../wizard/server/checks.ts";
import { openWizard, tellLead } from "../feature/wizard.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const { values, positionals } = parseArgs({ allowPositionals: true, options: { runs: { type: "string", default: "3" } } });
const runs = Number(values.runs);
const pick = positionals.length > 0 ? positionals : ["cli", "checks", "app"];
const times = new Map<string, number[]>();

function note(name: string, ms: number): void {
  times.set(name, [...(times.get(name) ?? []), ms]);
}

async function timed<T>(name: string, work: () => Promise<T> | T): Promise<T> {
  const start = performance.now();
  const result = await work();
  note(name, performance.now() - start);
  return result;
}

async function cli(): Promise<void> {
  await timed("cli: factory check autonomy", () => spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", "check", "autonomy"], { cwd: ROOT }));
}

async function checks(): Promise<void> {
  const steps = readConfig(ROOT).checks;
  for (const step of steps) await timed(`checks: ${step.name} alone`, () => runChecks(ROOT, ROOT, "HEAD", [step], "full"));
  await timed("checks: full run", () => runChecks(ROOT, ROOT, "HEAD", steps, "full"));
  await timed("checks: inner loop (related)", () => runChecks(ROOT, ROOT, "HEAD", steps, "related"));
}

async function app(): Promise<void> {
  const wizard = await timed("app: open until the project list is usable", async () => {
    const opened = await openWizard({ approval: "auto" });
    await opened.page.getByRole("button", { name: "demo", exact: true }).click();
    return opened;
  });
  const { page } = wizard;
  await timed("app: start the lead (fake agent)", async () => {
    await page.getByRole("button", { name: "Start lead for demo" }).click();
    await page.getByRole("button", { name: "Send", exact: true }).waitFor();
  });
  await timed("app: start a thread (fake agent)", async () => {
    await tellLead(page, "start thread: bench task");
    await page.getByText("Thread: started.").last().waitFor();
  });
  await timed("app: reload until usable", async () => {
    await page.reload();
    await page.getByRole("button", { name: "demo", exact: true }).waitFor();
  });
  await wizard.close();
}

async function agent(): Promise<void> {
  const config = readConfig(ROOT);
  const profile = config.agents.profiles[config.agents.default];
  await timed(`agent: ${config.agents.default} answers initialize`, () => new Promise<void>((done, fail) => {
    const child = spawn(profile.command, profile.args ?? [], { cwd: ROOT, stdio: ["pipe", "pipe", "ignore"], shell: process.platform === "win32" });
    const stop = setTimeout(() => (child.kill(), fail(new Error("the agent did not answer in 2 minutes"))), 120_000);
    child.stdout.on("data", (chunk: Buffer) => {
      if (!chunk.toString().includes('"result"')) return;
      clearTimeout(stop);
      child.kill();
      done();
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: 1, clientCapabilities: {} } })}\n`);
  }));
}

const benches: Record<string, () => Promise<void>> = { cli, checks, app, agent };
for (let i = 0; i < runs; i++) for (const name of pick) await benches[name]();
const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
console.log("| Step | Median | Runs |\n| --- | --- | --- |");
for (const [name, list] of times) console.log(`| ${name} | ${(median(list) / 1000).toFixed(2)} s | ${list.length} |`);
