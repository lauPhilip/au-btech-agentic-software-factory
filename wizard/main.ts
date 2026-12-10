// Factory Wizard: the Electron main process. Runs the agent sessions in Node and shows the UI in its own window, talking over IPC
// instead of a local web server. No top-level await: Electron fires ready only after the ESM entry has loaded. Usage: npm run wizard -- [--repo <path>]
import { app, BrowserWindow, ipcMain, protocol, type IpcMainEvent, type WebContents } from "electron";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { Hub, type Client } from "../desk/server/hub.ts";
import { readConfig, Sessions } from "../desk/server/sessions.ts";

const SCHEME = "wizard";
const UI_DIR = resolve(import.meta.dirname, "../desk-ui");
const CSP = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
].join("; ");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

function uiPath(dir: string, path: string): string | undefined {
  const file = resolve(dir, `.${path === "/" ? "/index.html" : decodeURIComponent(path)}`);
  if (!file.startsWith(dir + sep) || !existsSync(file) || !statSync(file).isFile()) return undefined;
  return file;
}

function serveUi(): void {
  protocol.handle(SCHEME, (request) => {
    const file = uiPath(UI_DIR, new URL(request.url).pathname);
    if (!file) return new Response("not found", { status: 404 });
    const headers = { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "content-security-policy": CSP };
    return new Response(readFileSync(file), { headers });
  });
}

function openWindow(hub: Hub): void {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    title: "Factory Wizard",
    backgroundColor: "#3a6b4c",
    webPreferences: { preload: join(import.meta.dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  const contents: WebContents = win.webContents;
  let client: Client | undefined;
  const ready = (event: IpcMainEvent) => {
    if (event.sender !== contents) return;
    client?.detach();
    client = hub.attach((e) => contents.send("wizard:event", e));
  };
  const receive = (event: IpcMainEvent, raw: unknown) => {
    if (event.sender === contents) client?.receive(raw);
  };
  ipcMain.on("wizard:ready", ready);
  ipcMain.on("wizard:send", receive);
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event, url) => {
    if (!url.startsWith(`${SCHEME}://`)) event.preventDefault();
  });
  win.on("closed", () => {
    client?.detach();
    ipcMain.off("wizard:ready", ready);
    ipcMain.off("wizard:send", receive);
  });
  void win.loadURL(`${SCHEME}://app/index.html`);
}

function main(): void {
  const { values } = parseArgs({ args: process.argv.slice(2), options: { repo: { type: "string", default: "." } }, strict: false });
  const repo = resolve(String(values.repo));
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
  void app.whenReady().then(() => start(repo));
}

function start(repo: string): void {
  serveUi();
  const hub: Hub = new Hub(() => ({ type: "hello", data: { repo, sessions: sessions.list() } }));
  const sessions: Sessions = new Sessions(repo, hub, readConfig(repo));
  sessions.register();
  openWindow(hub);
  app.on("window-all-closed", () => void sessions.closeAll().finally(() => app.quit()));
}

main();
