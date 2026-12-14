// Factory Wizard dev mode (npm run wizard:dev): builds the Wizard, opens it, and rebuilds when a source file is saved.
// A change only under wizard/ui/ reloads the window (main.ts watches the reload stamp in dist/wizard when FACTORY_WIZARD_DEV is set); any other change
// restarts the app, closing it with its process tree first. Arguments after -- go to the Wizard, as with npm run wizard.
import { execSync, spawn, type ChildProcess } from "node:child_process";
import { watch, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, sep } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const WATCHED = ["wizard", "src", "brand"];
const RELOAD_STAMP = join("dist", "wizard", "reload.stamp");

export function needsRestart(changed: string[]): boolean {
  return changed.some((file) => !file.startsWith("wizard/ui/"));
}

function build(): boolean {
  try {
    execSync("npm run wizard:build", { cwd: ROOT, stdio: "inherit" });
    return true;
  } catch {
    return false;
  }
}

function open(): ChildProcess {
  const electron = createRequire(import.meta.url)("electron") as unknown as string;
  return spawn(electron, ["dist/wizard/main.js", ...process.argv.slice(2)], { cwd: ROOT, stdio: "inherit", env: { ...process.env, FACTORY_WIZARD_DEV: "1" } });
}

function close(app: ChildProcess): void {
  if (process.platform === "win32") execSync(`taskkill /pid ${app.pid} /T /F`, { stdio: "ignore" });
  else app.kill();
}

function main(): void {
  if (!build()) process.exit(1);
  let app = open();
  let pending = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  const flush = () => {
    const changed = [...pending];
    pending = new Set();
    console.log(`\nChanged: ${changed.join(", ")}`);
    if (!build()) return;
    if (!needsRestart(changed)) return writeFileSync(join(ROOT, RELOAD_STAMP), String(Date.now()));
    app.removeAllListeners("exit");
    close(app);
    app = open();
    app.on("exit", () => process.exit(0));
  };
  app.on("exit", () => process.exit(0));
  for (const dir of WATCHED) {
    watch(join(ROOT, dir), { recursive: true }, (_event, name) => {
      if (!name) return;
      pending.add(relative(ROOT, join(ROOT, dir, name)).split(sep).join("/"));
      clearTimeout(timer);
      timer = setTimeout(flush, 300);
    });
  }
}

if (process.argv[1] && relative(process.argv[1], import.meta.filename) === "") main();
