// Page capture for Verify screenshots: opens a URL in a hidden, sandboxed Electron window at the given width, waits for it to load,
// and returns a PNG plus the page's console warnings and errors. Nothing is downloaded; it uses the Chromium the Wizard already ships.
// electronPlay plays a storyboard (server/storyboard.ts) in the same kind of window: it clicks by visible text, types into a field found
// by its label, placeholder or name, waits up to 5 s for expected text, and takes a PNG after each step. It stops at the first failed step.
// Electron's own security warnings (it shows them in unpackaged apps) are left out: they are about the Wizard, not the page under test.
// Background throttling is off, since Chromium may stop painting a hidden window and then capturePage never returns (seen on Windows CI).
import { BrowserWindow } from "electron";
import type { Capture } from "./server/screenshots.ts";
import type { Frame, Play, Step } from "./server/storyboard.ts";

const hidden = (width: number) =>
  new BrowserWindow({
    show: false,
    width,
    height: 900,
    webPreferences: { offscreen: true, backgroundThrottling: false, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const electronCapture: Capture = async (url, width) => {
  const win = hidden(width);
  const lines: string[] = [];
  win.webContents.on("console-message", (e) => {
    if ((e.level === "error" || e.level === "warning") && !e.message.startsWith("Electron Security Warning")) lines.push(`${e.level}: ${e.message}`);
  });
  try {
    await win.loadURL(url);
    await pause(400);
    const image = await win.webContents.capturePage();
    return { png: image.toPNG(), console: lines };
  } finally {
    win.destroy();
  }
};

const CLICK = `(t) => { const els = [...document.querySelectorAll("button, a, [role=button], input[type=submit], input[type=button], summary")];
  const el = els.find((e) => (e.innerText || e.value || e.getAttribute("aria-label") || "").trim().includes(t)); if (!el) return false; el.click(); return true; }`;
const TYPE = `(into, text) => { const label = [...document.querySelectorAll("label")].find((l) => l.innerText.includes(into));
  const fields = [...document.querySelectorAll("input, textarea")];
  const el = label?.control ?? fields.find((f) => [f.getAttribute("aria-label"), f.placeholder, f.name].some((v) => v && v.includes(into)));
  if (!el) return false; el.focus(); el.value = text; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); return true; }`;

async function step(win: BrowserWindow, base: string, s: Step): Promise<Frame> {
  const run = (fn: string, ...args: string[]) =>
    win.webContents.executeJavaScript(`(${fn})(${args.map((a) => JSON.stringify(a)).join(",")})`) as Promise<boolean>;
  if ("open" in s) return (await win.loadURL(new URL(s.open, base).href), { ok: true, note: "opened" });
  if ("click" in s) return (await run(CLICK, s.click)) ? { ok: true, note: "clicked" } : { ok: false, note: `nothing to click with "${s.click}"` };
  if ("type" in s) return (await run(TYPE, s.type.into, s.type.text)) ? { ok: true, note: "typed" } : { ok: false, note: `no field "${s.type.into}"` };
  for (let i = 0; i < 25; i++) {
    if (await run("(t) => document.body.innerText.includes(t)", s.expect)) return { ok: true, note: "shown" };
    await pause(200);
  }
  return { ok: false, note: `"${s.expect}" never showed` };
}

export const electronPlay: Play = async (url, width, steps) => {
  const win = hidden(width);
  const frames: Frame[] = [];
  try {
    await win.loadURL(url);
    for (const s of steps) {
      const frame = await step(win, url, s).catch((err: Error) => ({ ok: false, note: err.message }));
      await pause(200);
      frames.push({ ...frame, png: (await win.webContents.capturePage()).toPNG() });
      if (!frame.ok) break;
    }
    return frames;
  } finally {
    win.destroy();
  }
};
