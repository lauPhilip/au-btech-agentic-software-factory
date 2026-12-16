// Auto-update for the Wizard (specs/auto-update/proposal.md): after the person clicks Update now, electron-updater downloads the new version
// that the update check (updates.ts) found, checks its sha512 against the release's latest.yml, and installs it on Restart to update or when the
// Wizard quits. Nothing downloads or installs without that click. Windows (per-user NSIS, silent) and Linux (AppImage, .deb) can install;
// Mac needs a paid Apple signature and the Store updates its own build, so both keep the Download button. When agents are working, Restart asks
// first. The updater is passed in (install-start.ts makes the real one), so unit tests use a fake.
import type { Hub } from "./hub.ts";
import type { Updates } from "./updates.ts";

export type Phase = "idle" | "downloading" | "ready" | "error";

export interface InstallView {
  can: boolean;
  why?: string;
  phase: Phase;
  version?: string;
  percent?: number;
  error?: string;
  busy?: boolean;
}

export interface Updater {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  setFeedURL(options: { provider: "generic"; url: string }): void;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
  on(event: string, listener: (arg: never) => void): unknown;
}

export interface InstallSource {
  platform: NodeJS.Platform;
  packaged: boolean;
  store?: boolean;
  testUrl?: string;
  appImage?: string;
  packageType?: string;
}

export function canInstall(source: InstallSource): { can: boolean; why?: string } {
  if (source.store) return { can: false, why: "The Microsoft Store keeps this app up to date." };
  if (source.platform === "darwin")
    return { can: false, why: "On a Mac, download the new version from the release page. Mac updates need a paid Apple signature." };
  if (!source.packaged && !source.testUrl) return { can: false, why: "From a checkout, update with git pull." };
  if (source.platform === "win32" || source.testUrl) return { can: true };
  if (source.platform === "linux" && (source.appImage || source.packageType === "deb")) return { can: true };
  return { can: false, why: "Install the new version from the release page." };
}

export function feedFor(releaseUrl: string, version: string, testUrl?: string): string {
  if (testUrl) return new URL(`download/v${version}`, testUrl).href;
  return releaseUrl.replace("/releases/tag/", "/releases/download/");
}

export function message(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|net::/.test(text)) return "Could not reach the download. Check your connection and try again.";
  if (/sha512|checksum/i.test(text)) return "The download did not match the release. Nothing was installed.";
  if (/404|Cannot find/i.test(text)) return "This release has no update file. Use Download instead.";
  return text.split("\n")[0].slice(0, 200);
}

export class Install {
  private phase: Phase = "idle";
  private version?: string;
  private percent?: number;
  private error?: string;
  private hooked = false;

  constructor(
    private readonly make: () => Updater,
    private readonly allowed: { can: boolean; why?: string },
    private readonly changed: (view: InstallView) => void = () => {},
    private readonly onQuit = true,
  ) {}

  view(busy?: boolean): InstallView {
    const view: InstallView = { ...this.allowed, phase: this.phase };
    if (this.version) view.version = this.version;
    if (this.percent !== undefined) view.percent = this.percent;
    if (this.error) view.error = this.error;
    if (busy) view.busy = true;
    return view;
  }

  async start(version: string, feed: string): Promise<InstallView> {
    if (!this.allowed.can) return this.view();
    if (this.version === version && (this.phase === "downloading" || this.phase === "ready")) return this.view();
    const updater = this.updater();
    this.set("downloading", version, 0);
    try {
      updater.setFeedURL({ provider: "generic", url: feed });
      await updater.checkForUpdates();
      await updater.downloadUpdate();
      if (this.phase === "downloading") this.set("ready", version);
    } catch (error) {
      this.set("error", version, undefined, message(error));
    }
    return this.view();
  }

  restart(force: boolean, busy: boolean): InstallView {
    if (this.phase !== "ready") return this.view();
    if (busy && !force) return this.view(true);
    this.updater().quitAndInstall(true, true);
    return this.view();
  }

  private updater(): Updater {
    const updater = this.make();
    if (this.hooked) return updater;
    this.hooked = true;
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = this.onQuit;
    updater.on("download-progress", (p: { percent?: number }) => {
      if (this.phase === "downloading") this.set("downloading", this.version, Math.floor(p.percent ?? 0));
    });
    updater.on("update-downloaded", () => this.set("ready", this.version));
    updater.on("error", (error: unknown) => {
      if (this.phase === "downloading") this.set("error", this.version, undefined, message(error));
    });
    return updater;
  }

  private set(phase: Phase, version?: string, percent?: number, error?: string): void {
    const same = phase === this.phase && percent === this.percent && version === this.version && error === this.error;
    this.phase = phase;
    this.version = version;
    this.percent = phase === "downloading" ? percent : undefined;
    this.error = error;
    if (!same) this.changed(this.view());
  }
}

export function registerInstall(hub: Hub, install: Install, updates: Updates, busy: () => boolean, testUrl?: string): void {
  const tell = (data: InstallView) => hub.broadcast({ type: "install", data });
  hub.on("install.get", (_e, reply) => reply({ type: "install", data: install.view() }));
  hub.on("install.start", () => {
    const latest = updates.view().latest;
    if (latest) void install.start(latest.version, feedFor(latest.url, latest.version, testUrl));
  });
  hub.on("install.restart", (event) => tell(install.restart((event.data as { force?: unknown } | undefined)?.force === true, busy())));
}
