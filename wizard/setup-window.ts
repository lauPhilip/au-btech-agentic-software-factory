// Setup window: sets up a new factory in a company repo with no terminal. It opens setup.html in a Wizard window with its own hub, whose
// handlers are in server/setup-flow.ts, and resolves with the repo once the page sends setup.open, or undefined when the window closes.
// Then main.ts opens the Wizard on that repo as usual. Folders come from the same picker as the Welcome window (FACTORY_WIZARD_PICK in tests).
import { app, type BrowserWindow } from "electron";
import { Hub } from "./server/hub.ts";
import { registerSetupFlow } from "./server/setup-flow.ts";
import { openConsole } from "./server/github.ts";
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
