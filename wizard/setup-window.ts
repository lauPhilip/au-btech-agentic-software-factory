// Setup window: sets up a new factory in a company repo with no terminal. It opens setup.html in a Wizard window with its own hub, whose
// handlers are in server/setup-flow.ts, and resolves with the repo once the page sends setup.open, or undefined when the window closes.
// Then main.ts opens the Wizard on that repo as usual. Folders come from the same picker as the Welcome window (FACTORY_WIZARD_PICK in tests).
// Once the setup has run (server/setup-run.ts), step 5 signs in with the new factory's own agent settings, as the Wizard will use them;
// FACTORY_WIZARD_SETUP_AGENTS (tests only) names a repo whose agents to use instead.
import { app, safeStorage, type BrowserWindow } from "electron";
import { join } from "node:path";
import { registerSetupRun } from "./server/setup-run.ts";
import { registerAgents } from "./server/signin.ts";
import { openConsole, registerGitHub } from "./server/github.ts";
import { registerModels } from "./server/models.ts";
import { AgentChoices, registerChoices, storeCrypt } from "./server/choices.ts";
import { direct, install, readLocks } from "./server/packages.ts";
import { readConfig, spawnConnect, type Connect } from "./server/sessions.ts";
import { Hub } from "./server/hub.ts";
import { registerSetupFlow } from "./server/setup-flow.ts";
import { realRun } from "../src/setup/steps.ts";
import { openWindow, serveUi } from "./window.ts";
import { picker } from "./welcome.ts";
import type { AppPaths } from "./paths.ts";

export function setupWindow(paths: AppPaths): Promise<string | undefined> {
  serveUi(paths);
  const hub = new Hub(() => ({ type: "setup.hello", data: { version: app.getVersion(), platform: process.platform } }));
  let win: BrowserWindow | undefined;
  let choose: (() => Promise<string | undefined>) | undefined;
  const pick = () => choose?.() ?? Promise.resolve(undefined);
  registerSetupFlow(hub, { pick, run: realRun, open: openConsole });
  const ready = (dir: string) => {
    const config = readConfig(process.env.FACTORY_WIZARD_SETUP_AGENTS ?? dir);
    const packages = join(app.getPath("userData"), "agent-packages");
    const locks = readLocks(dir);
    const connect: Connect = (agent, cwd) =>
      spawnConnect(
        direct(agent, packages, (a) => void install([a], packages, locks), locks),
        cwd,
      );
    const choices = new AgentChoices(join(app.getPath("userData"), "agents.json"), storeCrypt(safeStorage));
    void choices.apply(config.agents);
    registerChoices(hub, choices, config.agents);
    registerAgents(hub, config.agents, dir, connect, config.checkSeconds);
    registerModels(hub);
    registerGitHub(hub);
  };
  registerSetupRun(hub, { run: realRun, version: app.getVersion(), ready });
  return new Promise((done) => {
    let repo: string | undefined;
    hub.on("setup.open", (e) => {
      repo = String((e.data as { repo?: string } | undefined)?.repo ?? "") || undefined;
      win?.destroy();
    });
    win = openWindow(hub, paths, "setup.html");
    choose = picker(win, "Pick the folder of your repo");
    win.on("closed", () => done(repo));
  });
}
