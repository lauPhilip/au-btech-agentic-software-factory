// Background mode for the Wizard: whether closing the window keeps it running in the tray, so tool jobs, triggers and the night shift (a trigger named Night) go on,
// and whether it starts at login with no window (--background). Both switches are kept in background.json in the app's data folder.
// Keep running is on by default, start at login is off. The window only hides when keep running is on and something is set to run.
// Start at login uses the per-user login item on Windows and Mac (no admin rights) and an XDG autostart file on Linux. It works in the
// installed app only, and not in the Store build. The hub messages background.get and background.set serve the Settings page.
// dataFolder picks the data folder: FACTORY_WIZARD_DATA if set, else "Factory Wizard Dev" when run from a checkout (Electron would name it
// "Electron" and share it with other apps), else the installed app's own. One Wizard runs per data folder; a second start says so and quits.
// noticeFor gives the system notice text for an event that needs a person while the window is closed: a new thread to OK, or a question.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Hub } from "./hub.ts";

const HIDDEN_FLAG = "--background";

export interface LoginItem {
  set(on: boolean): void;
}

export interface BackgroundView {
  keep: boolean;
  login: boolean;
  loginAllowed: boolean;
  why?: string;
}

interface Saved {
  keep?: boolean;
  login?: boolean;
  told?: boolean;
}

export interface LoginSource {
  platform: NodeJS.Platform;
  packaged: boolean;
  store: boolean;
  exe: string;
  home: string;
  setLoginItem(settings: { openAtLogin: boolean; args: string[] }): void;
}

export class Background {
  constructor(
    private readonly file: string,
    private readonly login: LoginItem | string,
  ) {}

  view(): BackgroundView {
    const saved = this.read();
    const allowed = typeof this.login !== "string";
    return { keep: saved.keep !== false, login: allowed && saved.login === true, loginAllowed: allowed, ...(allowed ? {} : { why: this.login }) };
  }

  keep(): boolean {
    return this.view().keep;
  }

  set(change: { keep?: boolean; login?: boolean }): BackgroundView {
    const saved = this.read();
    if (typeof change.keep === "boolean") saved.keep = change.keep;
    if (typeof change.login === "boolean" && typeof this.login !== "string") {
      this.login.set(change.login);
      saved.login = change.login;
    }
    this.write(saved);
    return this.view();
  }

  firstHide(): boolean {
    const saved = this.read();
    if (saved.told) return false;
    this.write({ ...saved, told: true });
    return true;
  }

  private read(): Saved {
    try {
      return JSON.parse(readFileSync(this.file, "utf8")) as Saved;
    } catch {
      return {};
    }
  }

  private write(saved: Saved): void {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify(saved, null, 2));
  }
}

export function hideOnClose(keep: boolean, triggers: { enabled: boolean }[]): boolean {
  return keep && triggers.some((t) => t.enabled);
}

export function startHidden(argv: string[], openedAtLogin = false): boolean {
  return openedAtLogin || argv.includes(HIDDEN_FLAG);
}

export function autostartText(exe: string): string {
  return ["[Desktop Entry]", "Type=Application", "Name=Factory Wizard", `Exec="${exe}" ${HIDDEN_FLAG}`, "X-GNOME-Autostart-enabled=true", ""].join("\n");
}

export function loginItem(source: LoginSource): LoginItem | string {
  if (source.store) return "The Store app can't start at login yet.";
  if (!source.packaged) return "Start at login works in the installed app.";
  if (source.platform === "linux") {
    const file = join(source.home, ".config", "autostart", "factory-wizard.desktop");
    return {
      set: (on) => {
        if (!on) return existsSync(file) ? rmSync(file) : undefined;
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, autostartText(source.exe));
      },
    };
  }
  return { set: (on) => source.setLoginItem({ openAtLogin: on, args: [HIDDEN_FLAG] }) };
}

export function dataFolder(env: string | undefined, packaged: boolean, appData: string): string | undefined {
  if (env) return resolve(env);
  return packaged ? undefined : join(appData, "Factory Wizard Dev");
}

export function alreadyRunning(folder: string): string {
  return `Factory Wizard already runs on ${folder}. Opened its window instead.`;
}

export function noticeFor(event: { type: string; data?: unknown }): string | undefined {
  if (event.type === "thread.approval") return "A new thread waits for your OK.";
  if (event.type === "thread.state" && (event.data as { state?: string } | undefined)?.state === "waiting") return "A thread asks you a question.";
  return undefined;
}

export function registerBackground(hub: Hub, background: Background): void {
  hub.on("background.get", (_e, reply) => reply({ type: "background", data: background.view() }));
  hub.on("background.set", (event) => {
    const data = (event.data ?? {}) as { keep?: unknown; login?: unknown };
    const pick = (v: unknown) => (typeof v === "boolean" ? v : undefined);
    try {
      hub.broadcast({ type: "background", data: background.set({ keep: pick(data.keep), login: pick(data.login) }) });
    } catch (err) {
      hub.broadcast({ type: "error", data: `Start at login could not be changed: ${(err as Error).message}` });
    }
  });
}
