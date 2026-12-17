// Factory Wizard tray mode: closing the window keeps the app running with a tray icon when keep running is on and a job or trigger is set
// to run, so jobs, triggers and the night shift go on (server/background.ts). The first time, a system notice says so. Click the icon or
// Open to bring the window back, Quit to stop. Any quit, from the tray or an update install (app.quit), first runs the cleanup and skips
// the window's switch-off. One Wizard runs per data folder: starting it again opens the window of the one that runs. A desktop with no tray
// or notices still keeps running; starting the Wizard again opens the window.
// While no window is open, a system notice says when a thread asks a person, once per kind until the window opens; a click opens it.
import { app, BrowserWindow, Menu, nativeImage, Notification, Tray } from "electron";
import { join } from "node:path";
import { alreadyRunning, Background, dataFolder, hideOnClose, loginItem, noticeFor, registerBackground, startHidden } from "./server/background.ts";
import type { Hub } from "./server/hub.ts";

export interface AppParts {
  icon: string;
  triggers(): { enabled: boolean }[];
  open(): void;
  cleanup(): Promise<void>;
}

interface TrayDeps extends Omit<AppParts, "triggers"> {
  background: Background;
  hide(): boolean;
  running(): number;
}

let quitting = false;
let reopen: () => void = () => undefined;

export function isQuitting(): boolean {
  return quitting;
}

export function oneWizard(): boolean {
  const folder = dataFolder(process.env.FACTORY_WIZARD_DATA, app.isPackaged, app.getPath("appData"));
  if (folder) app.setPath("userData", folder);
  if (!app.requestSingleInstanceLock()) {
    console.error(alreadyRunning(app.getPath("userData")));
    return false;
  }
  app.on("second-instance", () => reopen());
  return true;
}

export function backgroundMode(hub: Hub, parts: AppParts): void {
  const store = process.windowsStore === true || process.env.FACTORY_WIZARD_STORE === "1";
  const setLoginItem = (s: { openAtLogin: boolean; args: string[] }) => app.setLoginItemSettings(s);
  const source = { platform: process.platform, packaged: app.isPackaged, store, exe: process.execPath, home: app.getPath("home"), setLoginItem };
  const background = new Background(join(app.getPath("userData"), "background.json"), loginItem(source));
  registerBackground(hub, background);
  const on = () => parts.triggers().filter((t) => t.enabled);
  const hidden = startHidden(process.argv, process.platform === "darwin" && app.getLoginItemSettings().wasOpenedAtLogin);
  const show = runInTray({ ...parts, background, hide: () => hideOnClose(background.keep(), on()), running: () => on().length }, hidden);
  const told = new Set<string>();
  hub.attach((event) => {
    if (BrowserWindow.getAllWindows().length) return told.clear();
    const text = noticeFor(event);
    if (!text || told.has(text)) return;
    told.add(text);
    tell(text, show);
  });
}

function runInTray(deps: TrayDeps, hidden: boolean): () => void {
  let tray: Tray | undefined;
  const show = () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return deps.open();
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };
  const toTray = () => {
    try {
      tray ??= makeTray(deps, show);
      tray.setContextMenu(menu(deps, show));
    } catch {
      tray = undefined;
    }
  };
  reopen = show;
  app.on("window-all-closed", () => {
    if (quitting || !deps.hide()) return app.quit();
    toTray();
    if (deps.background.firstHide()) tell("Factory Wizard is still running your jobs. Quit from the tray icon.");
  });
  let cleaned = false;
  app.on("before-quit", (event) => {
    quitting = true;
    if (cleaned) return;
    event.preventDefault();
    void deps.cleanup().finally(() => {
      cleaned = true;
      app.quit();
    });
  });
  if (hidden) toTray();
  else show();
  return show;
}

function makeTray(deps: TrayDeps, show: () => void): Tray {
  const size = process.platform === "darwin" ? 16 : 32;
  const tray = new Tray(nativeImage.createFromPath(deps.icon).resize({ width: size, height: size }));
  tray.setToolTip("Factory Wizard: jobs keep running");
  tray.on("click", show);
  return tray;
}

function menu(deps: TrayDeps, show: () => void): Menu {
  const n = deps.running();
  return Menu.buildFromTemplate([
    { label: "Open Factory Wizard", click: show },
    { label: `${n} ${n === 1 ? "job or trigger" : "jobs and triggers"} on`, enabled: false },
    { type: "separator" },
    { label: "Quit", click: () => app.quit() },
  ]);
}

function tell(body: string, click?: () => void): void {
  try {
    if (!Notification.isSupported()) return;
    const note = new Notification({ title: "Factory Wizard", body });
    if (click) note.on("click", click);
    note.show();
  } catch {
    return;
  }
}
