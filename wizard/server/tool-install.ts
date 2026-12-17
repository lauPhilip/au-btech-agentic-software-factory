// Install buttons and the npx cache repair for the Wizard's setup check (setup.ts). On Windows, Install runs `winget install --id <id> -e`
// in a console window you can watch, so winget asks you about its terms itself; Mac and Linux get a link to the download page (setup.ts). A tool that winget
// just installed is not on the Wizard's PATH until a restart, so after each install addInstallDirs adds the folders these tools install into.
// GitHub sign-in is not a tool but uses the same button: it runs `gh auth login --web` in a console window, on every platform.
// Repair deletes the npx cache (npm-cache/_npx), which a broken `npx -y` install leaves half written; the UI asks first. Both answer with a
// fresh setup list, so the bar updates.
import { existsSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import type { Hub } from "./hub.ts";
import { terminalCommand } from "./signin.ts";
import type { Open } from "./github.ts";

const WINGET: Record<string, string> = { Node: "OpenJS.NodeJS.LTS", git: "Git.Git", uv: "astral-sh.uv", "GitHub CLI": "GitHub.cli" };
export const PAGES: Record<string, string> = {
  Node: "https://nodejs.org/en/download",
  npx: "https://nodejs.org/en/download",
  git: "https://git-scm.com/downloads",
  uv: "https://docs.astral.sh/uv/getting-started/installation/",
  "GitHub CLI": "https://cli.github.com",
};

export const SIGN_IN = "GitHub sign-in";
const LOGIN = ["auth", "login", "--web", "--git-protocol", "https", "--hostname", "github.com"];

export function installCommand(name: string, platform = process.platform): [string, string[]] | undefined {
  if (name === SIGN_IN) {
    const method = { id: "signin", name: "Sign in to GitHub", description: "", terminal: true, args: LOGIN, env: {} };
    return terminalCommand({ command: "gh", args: [], env: {}, local: false }, method, platform);
  }
  const id = WINGET[name];
  if (platform !== "win32" || !id) return undefined;
  const method = { id: "install", name: `Install ${name}`, description: "", terminal: true, args: ["install", "--id", id, "-e"], env: {} };
  return terminalCommand({ command: "winget", args: [], env: {}, local: false }, method, platform);
}

function installDirs(env: NodeJS.ProcessEnv = process.env, home = homedir()): string[] {
  const program = env.ProgramFiles ?? "C:\\Program Files";
  const local = env.LOCALAPPDATA ?? join(home, "AppData", "Local");
  return [
    join(local, "Microsoft", "WinGet", "Links"),
    join(home, ".local", "bin"),
    join(program, "nodejs"),
    join(program, "Git", "cmd"),
    join(program, "GitHub CLI"),
  ];
}

export function addInstallDirs(env: NodeJS.ProcessEnv = process.env, exists = existsSync): string {
  const key = "Path" in env ? "Path" : "PATH";
  const now = (env[key] ?? "").split(delimiter).filter(Boolean);
  const more = installDirs(env).filter((dir) => exists(dir) && !now.includes(dir));
  env[key] = [...now, ...more].join(delimiter);
  return env[key];
}

export function npxCache(env: NodeJS.ProcessEnv = process.env, platform = process.platform, home = homedir()): string {
  if (env.npm_config_cache) return join(env.npm_config_cache, "_npx");
  if (platform === "win32") return join(env.LOCALAPPDATA ?? join(home, "AppData", "Local"), "npm-cache", "_npx");
  return join(home, ".npm", "_npx");
}

export function registerInstall(hub: Hub, again: () => unknown, open: Open, cache = npxCache()): void {
  const answer = (reply: (e: { type: string; data: unknown }) => void) => reply({ type: "setup", data: again() });
  hub.on("setup.install", (e, reply) => {
    const name = String((e.data as { name?: string } | undefined)?.name ?? "");
    const command = installCommand(name);
    if (!command) return reply({ type: "error", data: `Install ${name} from ${PAGES[name] ?? "its website"}, then click Check again.` });
    void open(...command).then(() => {
      addInstallDirs();
      answer(reply);
    });
  });
  hub.on("setup.repair", (_e, reply) => {
    rmSync(cache, { recursive: true, force: true });
    answer(reply);
  });
}
