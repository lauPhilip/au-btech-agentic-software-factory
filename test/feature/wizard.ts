// Feature-test helper: makes a temp git repo with a "demo" project and a wizard.yaml whose agents are all the fake agent, then opens the real
// Factory Wizard window on it with Playwright (copy brings folders from this repo, such as integrations), with its own temp home so saved settings stay out of the user's profile.
// Needs npm run wizard:build first (npm run test:feature does it). Set WIZARD_EXE to test a packaged app instead of dist/wizard/main.js.
import { _electron, type ElectronApplication, type Page } from "playwright-core";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
export const FAKE_AGENT = join(ROOT, "test/feature/fake-agent.mjs");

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

export async function openWizard(options: RepoOptions = {}): Promise<Wizard> {
  const repo = makeRepo(options);
  const home = mkdtempSync(join(tmpdir(), "wizard-home-"));
  const exe = process.env.WIZARD_EXE;
  const sandbox = process.getuid?.() === 0 ? ["--no-sandbox"] : [];
  const app = await _electron.launch({
    ...(exe ? { executablePath: exe } : {}),
    args: [...(exe ? [] : [join(ROOT, "dist/wizard/main.js")]), ...sandbox, "--repo", repo],
    cwd: ROOT,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: home, APPDATA: home, LOCALAPPDATA: home, ELECTRON_DISABLE_SECURITY_WARNINGS: "1" },
    timeout: 60_000,
  });
  const page = await app.firstWindow();
  await page.waitForSelector("wizard-app");
  const child = app.process();
  const close = async () => {
    await Promise.race([app.close(), new Promise((r) => setTimeout(r, 15_000))]);
    if (child.exitCode === null) child.kill();
    for (const dir of [repo, home]) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  };
  return { app, page, repo, close };
}
