// Welcome window: what the Wizard shows on first start when it has no repo yet, instead of a bare folder picker. It says what a factory repo
// is, offers Set up a new factory, Open a factory repo and the setup guide, and says in the window when a folder is not a factory repo.
// It resolves with the repo, SETUP when you pick Set up a new factory (main.ts then opens setup-window.ts), or undefined when the window closes. The page (welcome-page.ts) has no script; its welcome:open and welcome:quit links are caught on navigation.
// FACTORY_WIZARD_PICK (tests only) answers the folder picker with these paths in turn, split by the path delimiter, since a native dialog can't be clicked.
// The setup window (setup-window.ts) uses the same picker.
import { BrowserWindow, dialog, shell } from "electron";
import { readFileSync } from "node:fs";
import { delimiter } from "node:path";
import { external } from "./links.ts";
import { isFactoryRepo } from "./server/repos.ts";
import { NOT_A_REPO, welcomeHtml } from "./welcome-page.ts";

export function picker(win: BrowserWindow, title = "Open your factory repo"): () => Promise<string | undefined> {
  const queue = process.env.FACTORY_WIZARD_PICK?.split(delimiter).filter(Boolean);
  if (queue) return () => Promise.resolve(queue.shift());
  return async () => (await dialog.showOpenDialog(win, { title, properties: ["openDirectory", "createDirectory"] })).filePaths[0];
}

export const SETUP = "welcome:setup";

export function welcome(icon: string): Promise<string | undefined> {
  const logo = `data:image/png;base64,${readFileSync(icon).toString("base64")}`;
  const win = new BrowserWindow({
    width: 640,
    height: 460,
    title: "Welcome to Factory Wizard",
    icon,
    backgroundColor: "#4E6E46",
    autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  const show = (note?: string) => void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(welcomeHtml(logo, note))}`);
  const pick = picker(win);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (external(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  show();
  return new Promise((done) => {
    let repo: string | undefined;
    win.on("closed", () => done(repo));
    win.webContents.on("will-navigate", (event, url) => {
      event.preventDefault();
      if (url === "welcome:quit") win.close();
      if (url === SETUP) {
        repo = SETUP;
        win.close();
      }
      if (url !== "welcome:open") return;
      void pick().then((picked) => {
        if (picked && isFactoryRepo(picked)) {
          repo = picked;
          win.close();
        } else show(picked ? NOT_A_REPO : undefined);
      });
    });
  });
}
