// Factory Wizard main window: serves the built UI over the app scheme and opens the window, wiring IPC to the hub, zoom keys,
// external links and the close handshake (the UI plays its switch-off, then sends window.close, or it closes after QUIT_MS). When the app
// quits (tray.ts) the window closes at once.
// The setup window (setup-window.ts) uses the same code with its own page, setup.html; serveUi only serves the scheme once.
import { BrowserWindow, ipcMain, protocol, shell, type IpcMainEvent, type WebContents } from "electron";
import { watchFile } from "node:fs";
import type { Client, Hub } from "./server/hub.ts";
import type { AppPaths } from "./paths.ts";
import { SCHEME, uiResponse } from "./protocol.ts";
import { zoomStep } from "./zoom.ts";
import { external } from "./links.ts";
import { windowAction } from "./frame.ts";
import { isQuitting } from "./tray.ts";

const QUIT_MS = 1000;

export function serveUi(paths: AppPaths): void {
  if (!protocol.isProtocolHandled(SCHEME)) protocol.handle(SCHEME, (request) => uiResponse(paths.ui, request.url));
}

export function openWindow(hub: Hub, paths: AppPaths, file = "index.html"): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    title: "Factory Wizard",
    icon: paths.icon,
    backgroundColor: "#3a6b4c",
    titleBarStyle: "hidden",
    webPreferences: { preload: paths.preload, contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  const contents: WebContents = win.webContents;
  if (process.env.FACTORY_WIZARD_DEV) watchFile(paths.reloadStamp, { interval: 500 }, () => contents.reload());
  let client: Client | undefined;
  const ready = (event: IpcMainEvent) => {
    if (event.sender !== contents) return;
    client?.detach();
    client = hub.attach((e) => contents.send("wizard:event", e));
  };
  let closing = false;
  const shut = () => {
    closing = true;
    if (!win.isDestroyed()) win.close();
  };
  win.on("close", (event) => {
    if (closing || isQuitting()) return;
    event.preventDefault();
    contents.send("wizard:event", { type: "window.closing" });
    setTimeout(shut, QUIT_MS);
  });
  const receive = (event: IpcMainEvent, raw: unknown) => {
    if (event.sender !== contents) return;
    const type = (raw as { type?: string } | undefined)?.type;
    if (type === "window.close") shut();
    else if (!windowAction(win, type)) client?.receive(raw);
  };
  ipcMain.on("wizard:ready", ready);
  ipcMain.on("wizard:send", receive);
  contents.setWindowOpenHandler(({ url }) => {
    if (external(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  contents.on("before-input-event", (event, input) => {
    const step = zoomStep(input);
    if (step === undefined) return;
    event.preventDefault();
    contents.setZoomLevel(step === 0 ? 0 : Math.min(3, Math.max(-2, contents.getZoomLevel() + step)));
  });
  contents.on("will-navigate", (event, url) => {
    if (!url.startsWith(`${SCHEME}://`)) event.preventDefault();
  });
  win.on("closed", () => {
    client?.detach();
    ipcMain.off("wizard:ready", ready);
    ipcMain.off("wizard:send", receive);
  });
  void win.loadURL(`${SCHEME}://app/${file}${process.env.FACTORY_WIZARD_PAGE ? `#${encodeURIComponent(process.env.FACTORY_WIZARD_PAGE)}` : ""}`);
  return win;
}
