// Page capture for Verify screenshots: opens a URL in a hidden, sandboxed Electron window at the given width, waits for it to load,
// and returns a PNG plus the page's console warnings and errors. Nothing is downloaded; it uses the Chromium the Wizard already ships.
import { BrowserWindow } from "electron";
import type { Capture } from "./server/screenshots.ts";

export const electronCapture: Capture = async (url, width) => {
  const win = new BrowserWindow({ show: false, width, height: 900, webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const lines: string[] = [];
  win.webContents.on("console-message", (e) => {
    if (e.level === "error" || e.level === "warning") lines.push(`${e.level}: ${e.message}`);
  });
  try {
    await win.loadURL(url);
    await new Promise((r) => setTimeout(r, 400));
    const image = await win.webContents.capturePage();
    return { png: image.toPNG(), console: lines };
  } finally {
    win.destroy();
  }
};
