// Speed benchmark for the factory: times the paths people wait on, so a speed PR can show before and after numbers (see specs/speed/proposal.md).
// Usage: npm run bench -- [cli] [checks] [app] [agent] [--runs 3]. With no names it runs cli, checks and app. "agent" starts the default agent
// profile from factory/wizard.yaml over ACP and times its answer to initialize; it may download the agent first. Prints the median of each step.
// "app" also notes the memory of each Electron process after start. "soak" (not in the default set) sends 100 lead messages and starts 5 threads,
// then fails if memory grew more than --max-growth MB (default 200) from after the lead started, or if the total passed --max-mb (default 1000).
// Set WIZARD_EXE to bench the packaged app. .github/workflows/bench.yml runs it every week on Windows.
import { spawn, spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { readConfig } from "../../wizard/server/sessions.ts";
import { runChecks } from "../../wizard/server/checks.ts";
import { openWizard, pickProject, startThread, tellLead, type Wizard } from "../feature/wizard.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { runs: { type: "string", default: "3" }, "max-mb": { type: "string", default: "1000" }, "max-growth": { type: "string", default: "200" } },
});
const runs = Number(values.runs);
const pick = positionals.length > 0 ? positionals : ["cli", "checks", "app"];
const times = new Map<string, number[]>();
const megabytes = new Map<string, number[]>();
const failures: string[] = [];

function note(name: string, ms: number, into = times): void {
  into.set(name, [...(into.get(name) ?? []), ms]);
}

async function memory(wizard: Wizard): Promise<Record<string, number>> {
  const metrics = await wizard.app.evaluate(({ app }) => app.getAppMetrics().map((m) => ({ type: m.type, kb: m.memory.workingSetSize })));
  const byType: Record<string, number> = { total: 0 };
  for (const m of metrics) {
    byType[m.type] = (byType[m.type] ?? 0) + m.kb / 1024;
    byType.total += m.kb / 1024;
  }
  return byType;
}

async function noteMemory(wizard: Wizard, when: string): Promise<number> {
  const byType = await memory(wizard);
  for (const [type, mb] of Object.entries(byType)) note(`memory ${when}: ${type}`, mb, megabytes);
  return byType.total;
}

async function startLead(wizard: Wizard): Promise<void> {
  await wizard.page.getByRole("button", { name: "Start lead for demo" }).click();
  await wizard.page.getByRole("button", { name: "Send", exact: true }).waitFor();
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
  const wizard = await timed("app: open until a project can be picked", async () => {
    const opened = await openWizard({ approval: "auto" });
    await pickProject(opened.page);
    return opened;
  });
  const { page } = wizard;
  await noteMemory(wizard, "after start");
  await timed("app: start the lead (fake agent)", () => startLead(wizard));
  await timed("app: start a thread (fake agent)", async () => {
    await tellLead(page, "start thread: bench task");
    await page.getByText("Thread: started.").last().waitFor();
  });
  await timed("app: reload until usable", async () => {
    await page.reload();
    await page.locator(".appbar").getByRole("combobox", { name: "Project" }).waitFor();
    await pickProject(page);
  });
  await wizard.close();
}

async function soak(): Promise<void> {
  const wizard = await openWizard({ approval: "auto" });
  const { page } = wizard;
  await pickProject(page);
  await startLead(wizard);
  const start = await noteMemory(wizard, "soak, lead started");
  const send = page.getByRole("button", { name: "Send", exact: true });
  await timed("soak: 100 lead messages", async () => {
    for (let i = 0; i < 100; i++) {
      await tellLead(page, `soak ${i}`);
      await send.and(page.locator(":enabled")).waitFor();
    }
  });
  await timed("soak: 5 threads", async () => {
    for (let i = 0; i < 5; i++) await startThread(page, `soak task ${i}`);
  });
  const end = await noteMemory(wizard, "soak, end");
  const maxMb = Number(values["max-mb"]);
  const maxGrowth = Number(values["max-growth"]);
  if (end - start > maxGrowth) failures.push(`memory grew ${Math.round(end - start)} MB in the soak, more than ${maxGrowth} MB`);
  if (end > maxMb) failures.push(`memory reached ${Math.round(end)} MB, more than ${maxMb} MB`);
  await wizard.close();
}

async function agent(): Promise<void> {
  const config = readConfig(ROOT);
  const profile = config.agents.profiles[config.agents.default];
  await timed(
    `agent: ${config.agents.default} answers initialize`,
    () =>
      new Promise<void>((done, fail) => {
        const child = spawn(profile.command, profile.args ?? [], { cwd: ROOT, stdio: ["pipe", "pipe", "ignore"], shell: process.platform === "win32" });
        const stop = setTimeout(() => (child.kill(), fail(new Error("the agent did not answer in 2 minutes"))), 120_000);
        child.stdout.on("data", (chunk: Buffer) => {
          if (!chunk.toString().includes('"result"')) return;
          clearTimeout(stop);
          child.kill();
          done();
        });
        child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: 1, clientCapabilities: {} } })}\n`);
      }),
  );
}

const benches: Record<string, () => Promise<void>> = { cli, checks, app, agent, soak };
for (let i = 0; i < runs; i++) for (const name of pick) await benches[name]();
const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
console.log("| Step | Median | Runs |\n| --- | --- | --- |");
for (const [name, list] of times) console.log(`| ${name} | ${(median(list) / 1000).toFixed(2)} s | ${list.length} |`);
for (const [name, list] of megabytes) console.log(`| ${name} | ${Math.round(median(list))} MB | ${list.length} |`);
for (const failure of failures) console.error(`Failed: ${failure}`);
if (failures.length > 0) process.exitCode = 1;
