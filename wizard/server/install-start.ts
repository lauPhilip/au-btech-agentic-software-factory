// Wires auto-update (install.ts) into the running app with the real electron-updater. It reads where the app runs: the platform, the Store,
// the AppImage path and the package type (deb) that electron-builder writes into resources. With FACTORY_WIZARD_UPDATE_URL (feature tests) it
// runs from a checkout too: forceDevUpdateConfig on, a small update config in the data folder, and any other version counts, so tests do not
// depend on the app's own version. On Linux it acts as an AppImage in the data folder, and it never installs on quit, so tests replace nothing.
import { app } from "electron";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import electronUpdater from "electron-updater";
import type { Hub } from "./hub.ts";
import { canInstall, Install, registerInstall, type Updater } from "./install.ts";
import type { Updates } from "./updates.ts";

function packageType(): string | undefined {
  try {
    return readFileSync(join(process.resourcesPath, "package-type"), "utf8").trim();
  } catch {
    return undefined;
  }
}

function makeUpdater(testUrl?: string): () => Updater {
  return () => {
    const updater = electronUpdater.autoUpdater;
    if (testUrl && !app.isPackaged) {
      const config = join(app.getPath("userData"), "dev-app-update.yml");
      writeFileSync(config, "provider: generic\nurl: " + testUrl + "\nupdaterCacheDirName: factory-wizard-test-updater\n");
      updater.forceDevUpdateConfig = true;
      updater.updateConfigPath = config;
      updater.disableDifferentialDownload = true;
      updater.allowDowngrade = true;
      if (process.platform === "linux") process.env.APPIMAGE ??= join(app.getPath("userData"), "test.AppImage");
    }
    return updater as unknown as Updater;
  };
}

export function startInstall(hub: Hub, updates: Updates, busy: () => boolean, store: boolean): void {
  const testUrl = process.env.FACTORY_WIZARD_UPDATE_URL || undefined;
  const allowed = canInstall({
    platform: process.platform,
    packaged: app.isPackaged,
    store,
    testUrl,
    appImage: process.env.APPIMAGE,
    packageType: packageType(),
  });
  const install = new Install(makeUpdater(testUrl), allowed, (data) => hub.broadcast({ type: "install", data }), !testUrl);
  registerInstall(hub, install, updates, busy, testUrl);
}
