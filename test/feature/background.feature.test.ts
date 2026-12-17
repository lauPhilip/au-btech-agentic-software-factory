// Feature test for background mode: with a tool job on, closing the window keeps the Wizard running in the tray, and the job's first run
// is logged. Starting the Wizard again on the same data folder does not start a second one: it says so, quits, and the running one opens its window.
// The second start runs with --no-sandbox, as Playwright starts the first, since CI runners have no setuid sandbox helper.
// Run from a checkout, its data folder is "Factory Wizard Dev", not Electron's default. With nothing set to run, or with Keep jobs and triggers running turned off on the Settings page, closing the window quits the app.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import electron from "electron";
import { openPage, openWizard, until, wizardYaml, type Wizard } from "./wizard.ts";

const connector = `name: erp
description: ERP reports from our own scripts
owner: "@ada"
environment: sandbox
status: draft
run: { command: factory, args: [integrations, serve, erp] }
hosts: []
secrets: []
tools: { read: [erp_stock], write: [], irreversible: [], deny: [] }
`;
const tools = `tools:
  - { name: erp_stock, description: Stock, run: [${JSON.stringify(process.execPath)}, -e, "console.log(42)"] }
`;
const job = `triggers:
  - { name: Stock check, on: every, then: tool, minutes: 5, tool: erp/erp_stock }
`;
const closeWindow = (wizard: Wizard) => wizard.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
const windows = (wizard: Wizard) => wizard.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);

const withJob = () =>
  openWizard({
    copy: ["integrations/scripts.schema.json"],
    files: { "factory/wizard.yaml": wizardYaml() + job, "integrations/erp/connector.yaml": connector, "integrations/erp/tools.yaml": tools },
  });

async function quits(wizard: Wizard): Promise<void> {
  const exited = new Promise((done) => wizard.app.process().on("exit", done));
  await closeWindow(wizard);
  await Promise.race([exited, new Promise((_, fail) => setTimeout(() => fail(new Error("the Wizard did not quit")), 20_000))]);
}

async function startAgain(wizard: Wizard): Promise<{ code: number | null; err: string }> {
  const { data, display } = await wizard.app.evaluate(({ app }) => ({ data: app.getPath("userData"), display: process.env.DISPLAY }));
  const exe = process.env.WIZARD_EXE ?? (electron as unknown as string);
  const main = process.env.WIZARD_EXE ? [] : [resolve(import.meta.dirname, "../../dist/wizard/main.js")];
  const env = { ...process.env, FACTORY_WIZARD_DATA: data, ...(display ? { DISPLAY: display } : {}) };
  const second = spawn(exe, [...main, "--no-sandbox", "--repo", wizard.repo], { env, stdio: ["ignore", "ignore", "pipe"] });
  let err = "";
  second.stderr.on("data", (d: Buffer) => (err += d.toString()));
  return new Promise((done) => second.on("exit", (code) => done({ code, err })));
}

test("with a job on, closing the window keeps the Wizard running, and starting it again opens the window", async () => {
  const wizard = await withJob();
  let out = "";
  wizard.app.process().stderr?.on("data", (d: Buffer) => (out += d.toString()));
  wizard.app.process().on("exit", (code, signal) => (out += `\nexit ${code} ${signal}`));
  try {
    const log = join(wizard.repo, ".factory/wizard/jobs.jsonl");
    await until(
      async () => existsSync(log) && readFileSync(log, "utf8").includes("job.ran"),
      (ran) => ran,
      60_000,
    );
    await closeWindow(wizard);
    assert.equal(
      await until(
        () => windows(wizard),
        (n) => n === 0,
        10_000,
      ),
      0,
    );
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(wizard.app.process().exitCode, null, `the Wizard quit when its window closed: ${out}`);
    assert.equal(await windows(wizard), 0);
    const opened = wizard.app.waitForEvent("window", { timeout: 30_000 });
    opened.catch(() => undefined);
    const second = await startAgain(wizard);
    assert.equal(second.code, 0, `the second start did not quit cleanly: ${second.err}`);
    assert.match(second.err, /Factory Wizard already runs on .+\. Opened its window instead\./);
    const page = await opened.catch((err: Error) => assert.fail(`${err.message}: ${out}`));
    await page.waitForSelector("wizard-app");
    assert.equal(await windows(wizard), 1);
  } finally {
    await wizard.close();
  }
});

test("from a checkout the Wizard uses its own data folder, and with nothing set to run, closing the window quits it", async () => {
  const wizard = await openWizard({ env: { FACTORY_WIZARD_DATA: "" } });
  try {
    const { data, appData } = await wizard.app.evaluate(({ app }) => ({ data: app.getPath("userData"), appData: app.getPath("appData") }));
    assert.equal(data, join(appData, "Factory Wizard Dev"));
    await quits(wizard);
  } finally {
    await wizard.close();
  }
});

test("with Keep jobs and triggers running turned off in Settings, closing the window quits even with a job on", async () => {
  const wizard = await withJob();
  try {
    const { page } = wizard;
    await openPage(page, "Settings");
    const keep = page.getByRole("checkbox", { name: "Keep jobs and triggers running" });
    await keep.waitFor();
    assert.equal(await keep.isChecked(), true);
    assert.equal(await page.getByRole("checkbox", { name: "Start at login, with no window" }).isDisabled(), true);
    await page.getByText("Start at login works in the installed app.").waitFor();
    await keep.uncheck();
    await page.getByText("Closing the window quits the Wizard").waitFor();
    await quits(wizard);
  } finally {
    await wizard.close();
  }
});
