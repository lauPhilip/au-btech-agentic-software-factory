// Feature-test helper: makes a temp git repo with a "demo" project and a wizard.yaml whose agents are all the fake agent, then opens the real
// Factory Wizard window on it with Playwright (copy brings folders from this repo, such as integrations), with its own temp home and data folder (FACTORY_WIZARD_DATA), so saved settings stay out of the user's profile and don't leak between tests on Windows.
// pickProject picks a project in the header, and openPage opens a page from the Desktop. until reads a value again until it is right or 5 s pass. drag fires the HTML drag events (dragstart, dragover, drop) with one shared DataTransfer: real mouse drags start a native OS drag on Windows that Playwright sometimes fails to catch, so the drop never came. tellLead and startThread talk to the fake lead, since only the lead starts threads. On Linux without a display it starts its own Xvfb on a free display and waits for its socket, since a fixed wait sometimes let Electron start first. Needs npm run wizard:build first (npm run test:feature does it). Set WIZARD_EXE to test a packaged app instead of dist/wizard/main.js; env adds or replaces variables for the app only.
// startThread clicks Start only when the approval card shows (approval: ask), and never waits for one that won't come.
// The window opens on the Workbench page (FACTORY_WIZARD_PAGE), not the Desktop. If the app does not close in time on Windows, close kills its whole process tree and retries removing the temp repo for up to 10 s, so agents let go of it. start: "recent" opens with no --repo from a folder that is not a factory repo, with the test repo saved as the last one used.
// start: "welcome" opens with no repo at all, so the Welcome window shows; its picker answers the home folder (not a factory repo), then the test repo.
// dir opens an existing repo instead of a temp one, and close leaves it in place (test/demo/eshop.ts uses it).
// VISIBLE keeps a covered window drawing: feature test files run 3 at once, and on the Windows CI screen (1024x768) each window covers the
// others. Windows then marks them hidden and stops animation frames, so Playwright's "stable" check before a click waited forever.
import { _electron, type ElectronApplication, type Locator, type Page } from "playwright-core";
import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
export const FAKE_AGENT = join(ROOT, "test/feature/fake-agent.mjs");
export const VISIBLE = ["--disable-features=CalculateNativeWinOcclusion", "--disable-backgrounding-occluded-windows"];

export interface Wizard {
  app: ElectronApplication;
  page: Page;
  repo: string;
  close: () => Promise<void>;
}

export interface RepoOptions {
  files?: Record<string, string>;
  copy?: string[];
  agents?: Record<string, Record<string, string>>;
  approval?: "ask" | "auto";
  start?: "flag" | "recent" | "welcome";
  dir?: string;
  env?: Record<string, string>;
}

export function wizardYaml(agents: Record<string, Record<string, string>> = { claude: {} }): string {
  const profile = (env: Record<string, string>) => `{ command: node, args: [${JSON.stringify(FAKE_AGENT)}], env: ${JSON.stringify(env)} }`;
  const lines = Object.entries(agents).map(([name, env]) => `  ${name}: ${profile(env)}`);
  return ["agent: claude", "agents:", ...lines, "event_log: local", ""].join("\n");
}

export function makeRepo(options: RepoOptions = {}): string {
  const repo = mkdtempSync(join(tmpdir(), "wizard-repo-"));
  const files: Record<string, string> = {
    "README.md": "# Demo\n",
    "factory/wizard.yaml": wizardYaml(options.agents),
    "factory/projects/demo/project.yaml": [
      "version: 1",
      "name: demo",
      "description: A demo project for feature tests.",
      "repos:",
      "  - github: example/demo",
      "    main: true",
      "threads:",
      `  approval: ${options.approval ?? "ask"}`,
      "  workspace: local",
      "",
    ].join("\n"),
    "factory/projects/demo/context.md": "Demo context.\n",
    ...options.files,
  };
  for (const path of options.copy ?? []) cpSync(join(ROOT, path), join(repo, path), { recursive: true });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" });
  git("init", "-q");
  git("config", "core.autocrlf", "false");
  git("add", ".");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init");
  return repo;
}

async function screen(): Promise<{ display?: string; xvfb?: ChildProcess }> {
  if (process.platform !== "linux" || process.env.DISPLAY) return {};
  for (let tries = 0; tries < 5; tries++) {
    const n = 100 + Math.floor(Math.random() * 800);
    if (existsSync(`/tmp/.X11-unix/X${n}`)) continue;
    const xvfb = spawn("Xvfb", [`:${n}`, "-screen", "0", "1440x900x24", "-nolisten", "tcp"], { stdio: "ignore" });
    for (const end = Date.now() + 10_000; Date.now() < end && xvfb.exitCode === null;) {
      if (existsSync(`/tmp/.X11-unix/X${n}`)) return { display: `:${n}`, xvfb };
      await new Promise((r) => setTimeout(r, 50));
    }
    xvfb.kill();
  }
  throw new Error("Xvfb did not start");
}

export async function openWizard(options: RepoOptions = {}): Promise<Wizard> {
  const repo = options.dir ?? makeRepo(options);
  const { display, xvfb } = await screen();
  const home = mkdtempSync(join(tmpdir(), "wizard-home-"));
  const exe = process.env.WIZARD_EXE;
  const sandbox = process.getuid?.() === 0 ? ["--no-sandbox"] : [];
  const recent = options.start === "recent";
  const fresh = options.start === "welcome";
  mkdirSync(join(home, "data"), { recursive: true });
  if (recent) {
    writeFileSync(join(home, "data", "repos.json"), JSON.stringify({ repos: [repo] }));
  }
  const app = await _electron.launch({
    ...(exe ? { executablePath: exe } : {}),
    args: [...VISIBLE, ...(exe ? [] : [join(ROOT, "dist/wizard/main.js")]), ...sandbox, ...(recent || fresh ? [] : ["--repo", repo])],
    cwd: recent || fresh ? home : ROOT,
    env: {
      ...process.env,
      HOME: home,
      XDG_CONFIG_HOME: home,
      APPDATA: home,
      LOCALAPPDATA: home,
      ELECTRON_DISABLE_SECURITY_WARNINGS: "1",
      FACTORY_WIZARD_PAGE: "workbench",
      FACTORY_WIZARD_DATA: join(home, "data"),
      ...(fresh ? { FACTORY_WIZARD_PICK: [home, repo].join(delimiter) } : {}),
      ...(display ? { DISPLAY: display } : {}),
      ...options.env,
    },
    timeout: 60_000,
  });
  const page = await app.firstWindow();
  if (!fresh) await page.waitForSelector("wizard-app");
  const child = app.process();
  const close = async () => {
    await Promise.race([app.close(), new Promise((r) => setTimeout(r, 15_000))]);
    if (child.exitCode === null && process.platform === "win32" && child.pid) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
    if (child.exitCode === null) child.kill();
    xvfb?.kill();
    const tries = process.platform === "win32" ? 50 : 10;
    for (const dir of options.dir ? [home] : [repo, home]) rmSync(dir, { recursive: true, force: true, maxRetries: tries, retryDelay: 200 });
  };
  return { app, page, repo, close };
}

export async function pickProject(page: Page, project = "demo"): Promise<void> {
  await page.locator(".appbar").getByRole("combobox", { name: "Project" }).selectOption(project);
}

export async function until<T>(read: () => Promise<T>, ok: (value: T) => boolean, ms = 5000): Promise<T> {
  let value = await read();
  for (const end = Date.now() + ms; !ok(value) && Date.now() < end; value = await read()) await new Promise((r) => setTimeout(r, 50));
  return value;
}

export async function commitAll(tree: string, message: string): Promise<void> {
  const git = (...args: string[]) => spawnSync("git", ["-C", tree, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" });
  const done = await until(
    async () => git("add", "-A").status === 0 && git("commit", "-qm", message).status === 0,
    (ok) => ok,
    10000,
  );
  if (!done) throw new Error(`git commit failed in ${tree}: ${git("commit", "-qm", message).stderr}`);
}

export async function drag(page: Page, from: Locator, to: Locator): Promise<void> {
  const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
  await from.dispatchEvent("dragstart", { dataTransfer });
  for (const type of ["dragenter", "dragover", "drop"]) await to.dispatchEvent(type, { dataTransfer });
  await from.dispatchEvent("dragend", { dataTransfer });
}

export async function openPage(page: Page, name: string): Promise<void> {
  await page.getByRole("navigation", { name: "Taskbar" }).getByRole("button", { name: "Desktop" }).click();
  await page.getByRole("group", { name: "Pages" }).getByRole("button", { name, exact: true }).click();
}

export async function tellLead(page: Page, text: string, project = "demo"): Promise<void> {
  const lead = page.locator("wizard-lead");
  const send = lead.getByRole("button", { name: "Send", exact: true });
  const start = lead.getByRole("button", { name: `Start lead for ${project}` });
  await send.or(start).first().waitFor();
  if (!(await send.isVisible())) await start.click();
  await lead.getByRole("textbox", { name: "Message the lead" }).fill(text);
  await send.click();
}

export async function startThread(page: Page, task: string, project = "demo"): Promise<void> {
  const started = page.getByText("Thread: started.");
  const before = await started.count();
  await tellLead(page, `start thread: ${task}`, project);
  const card = page.locator(".card", { hasText: `Start a thread? ${task}` });
  await Promise.race([card.waitFor(), started.nth(before).waitFor()]);
  if (await card.isVisible()) await card.getByRole("button", { name: "Start", exact: true }).click();
  await started.nth(before).waitFor();
}
