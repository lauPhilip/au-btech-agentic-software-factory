// Setup check for the Wizard: finds Node, npx, git and gh on PATH and the repo's own node_modules, which the checks need. A repo with no package.json needs none: its checks use the Wizard's own factory CLI.
// The installer does not bundle these tools, so the Wizard says what is missing and where to get it, with an Install button on Windows
// (tool-install.ts). The check itself only looks at files. Setting up a new factory also needs uv, for Copier (SETUP_TOOLS).
import { existsSync, statSync } from "node:fs";
import { delimiter, join } from "node:path";
import type { Hub } from "./hub.ts";
import { addInstallDirs, installCommand, PAGES, registerInstall } from "./tool-install.ts";
import { openConsole, type Open } from "./github.ts";

export interface SetupItem {
  name: string;
  ok: boolean;
  fix: string;
  install?: boolean;
  page?: string;
}

const TOOLS = [
  { name: "Node", command: "node", fix: "Install Node 22 or later from nodejs.org/en/download, then restart the Wizard." },
  { name: "npx", command: "npx", fix: "npx comes with Node. Install Node from nodejs.org/en/download." },
  { name: "git", command: "git", fix: "Install git from git-scm.com/downloads." },
  { name: "GitHub CLI", command: "gh", fix: "Install gh from cli.github.com, then run gh auth login. Only needed to open pull requests." },
];

export const SETUP_TOOLS = [
  ...TOOLS,
  { name: "uv", command: "uv", fix: "Install uv from docs.astral.sh/uv. It runs Copier, which copies the factory into your repo." },
];

function isFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile();
}

export function onPath(command: string, env: NodeJS.ProcessEnv = process.env, platform = process.platform): boolean {
  const dirs = (env.PATH ?? env.Path ?? "").split(platform === "win32" ? ";" : delimiter).filter(Boolean);
  const exts = platform === "win32" ? (env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";").filter(Boolean) : [""];
  return dirs.some((dir) => exts.some((ext) => isFile(join(dir, command + ext.toLowerCase())) || isFile(join(dir, command + ext))));
}

export function checkTools(env: NodeJS.ProcessEnv = process.env, platform = process.platform, tools = TOOLS): SetupItem[] {
  return tools.map(({ name, command, fix }) => ({
    name,
    ok: onPath(command, env, platform),
    fix,
    install: !!installCommand(name, platform),
    page: PAGES[name],
  }));
}

export function checkSetup(repo: string, env: NodeJS.ProcessEnv = process.env, platform = process.platform): SetupItem[] {
  const tools = checkTools(env, platform);
  const installed = ["tsx", "agentic-software-factory"].some((name) => existsSync(join(repo, "node_modules", name)));
  const deps = { name: "Repo packages", ok: installed || !existsSync(join(repo, "package.json")), fix: "Run npm ci in the repo once, so the checks can run." };
  return [...tools, deps];
}

export function registerSetup(hub: Hub, repo: string, open: Open = openConsole): void {
  addInstallDirs();
  hub.on("setup.get", (_e, reply) => reply({ type: "setup", data: checkSetup(repo) }));
  registerInstall(hub, () => checkSetup(repo), open);
}
