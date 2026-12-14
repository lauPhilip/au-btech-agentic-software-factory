// Factory Wizard app paths: the built UI, window icon, preload and tool server, all found next to the main bundle,
// so the same paths work from a checkout (dist/) and from an installed app. Nothing is read from the user's repo.
// reloadStamp is the file npm run wizard:dev touches to reload the window after a UI-only rebuild (wizard/dev.ts).
import { join, resolve } from "node:path";

export interface AppPaths {
  ui: string;
  icon: string;
  preload: string;
  mcp: string;
  reloadStamp: string;
}

export function appPaths(mainDir: string): AppPaths {
  const ui = resolve(mainDir, "../wizard-ui");
  return { ui, icon: join(ui, "twin-stacks-256.png"), preload: join(mainDir, "preload.cjs"), mcp: join(mainDir, "mcp.js"), reloadStamp: join(mainDir, "reload.stamp") };
}
