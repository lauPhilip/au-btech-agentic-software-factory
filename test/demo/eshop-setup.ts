// Shared setup for the simulated eShopOnWeb runs (test/demo/eshop.ts, scripted agent; test/demo/eshop-local.ts, small local model): adds an
// "eshop" project to a repo that already has the factory copied in, sets wizard.yaml keys by dotted path, commits that unless a run
// before did, opens the real Factory Wizard on it, and gives a shot() that saves numbered screenshots in DEMO_SHOTS. eShop's Web project
// fetches client libraries from cdnjs when it builds, so agent_hosts gets its two hosts on top of the defaults, as an adopter would add it.
// On Windows the Wizard keeps the real APPDATA: in a fresh one, parallel NuGet restores race to write NuGet.Config and break it. gh keeps
// its own config folder too, since the test home moves XDG_CONFIG_HOME and gh would look signed out. askLead clicks Start once and waits
// up to ms for the lead's box, since a local agent can take minutes to start (clicking again started extra, empty leads). A screenshot
// that fails once is tried again, as a busy Xvfb sometimes refuses one.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseDocument } from "yaml";
import type { Page } from "playwright-core";
import { openWizard, pickProject, type Wizard } from "../feature/wizard.ts";
import { DEFAULT_CONFIG } from "../../wizard/server/config.ts";

export const ROOT = resolve(import.meta.dirname, "../..");
export const ASK = "Basket totals are untested for empty baskets. Pin down what the code does today before anyone changes it.";
const project = (agent: string) =>
  `version: 1\nname: eshop\ndescription: eShopOnWeb, an ASP.NET Core web shop nobody has changed since January 2025.\nagent: ${agent}\nrepos:\n  - github: dotnet-architecture/eShopOnWeb\n    main: true\nthreads:\n  approval: ask\n  workspace: local\n`;
const context =
  "eShopOnWeb: ASP.NET Core 8. Domain code in src/ApplicationCore has no owner left. Tests in tests/UnitTests use xUnit. Run them with dotnet test.\n";

export interface Run {
  wizard: Wizard;
  repo: string;
  shots: string;
  shot: (name: string) => Promise<void>;
}

function ghConfig(): string {
  if (process.env.GH_CONFIG_DIR) return process.env.GH_CONFIG_DIR;
  if (process.platform === "win32" && process.env.APPDATA) return join(process.env.APPDATA, "GitHub CLI");
  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "gh");
}

export async function startRun(agent: string, settings: Record<string, unknown>): Promise<Run> {
  if (!process.env.DEMO_REPO) throw new Error("Set DEMO_REPO to a repo that has the factory copied in");
  const repo = resolve(process.env.DEMO_REPO);
  const shots = resolve(process.env.DEMO_SHOTS ?? join(ROOT, ".factory/demo/eshop"));
  const yaml = parseDocument(readFileSync(join(repo, "factory/wizard.yaml"), "utf8"));
  yaml.set("agent_hosts", [...(DEFAULT_CONFIG.agentHosts ?? []), "cdnjs.cloudflare.com", "api.cdnjs.com"]);
  for (const [path, value] of Object.entries(settings)) yaml.setIn(path.split("."), value);
  writeFileSync(join(repo, "factory/wizard.yaml"), yaml.toString());
  mkdirSync(join(repo, "factory/projects/eshop"), { recursive: true });
  writeFileSync(join(repo, "factory/projects/eshop/project.yaml"), project(agent));
  writeFileSync(join(repo, "factory/projects/eshop/context.md"), context);
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=demo", "-c", "user.email=demo@example.com", ...args]);
  git("add", "factory/wizard.yaml", "factory/projects/eshop");
  if (git("status", "--porcelain").length > 0)
    git("commit", "-qm", "(add): eShop project for Factory Wizard", "-m", "Co-authored-by: eShop Owner <owner@example.com>");
  mkdirSync(shots, { recursive: true });
  const wizard = await openWizard({ dir: repo, env: { ...(process.env.APPDATA ? { APPDATA: process.env.APPDATA } : {}), GH_CONFIG_DIR: ghConfig() } });
  let n = 0;
  const shot = async (name: string) => {
    await wizard.page.waitForTimeout(400);
    const path = join(shots, `${String(++n).padStart(2, "0")}-${name}.png`);
    await wizard.page.screenshot({ path }).catch(() => wizard.page.waitForTimeout(1000).then(() => wizard.page.screenshot({ path })));
    console.log(`step ${n}: ${name}`);
  };
  await wizard.page.setViewportSize({ width: 1440, height: 900 });
  await pickProject(wizard.page, "eshop");
  await shot("project");
  return { wizard, repo, shots, shot };
}

export async function askLead(page: Page, text: string, ms: number): Promise<void> {
  const lead = page.locator("wizard-lead");
  const start = lead.getByRole("button", { name: "Start lead for eshop" });
  const box = lead.getByRole("textbox", { name: "Message the lead" });
  const ready = async () => (await box.count()) > 0 && (await box.isEditable());
  let clicked = false;
  for (const end = Date.now() + ms; !(await ready()); await page.waitForTimeout(2000)) {
    if (Date.now() > end) throw new Error(`The lead was not ready in ${ms / 60_000} minutes`);
    if (!clicked && (await start.isVisible())) {
      await start.click();
      clicked = true;
    }
  }
  await box.fill(text);
  await lead.getByRole("button", { name: "Send", exact: true }).click();
}
