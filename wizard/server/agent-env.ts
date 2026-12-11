// Env for every agent the Wizard starts. Puts the ripgrep that ships with the Wizard (@vscode/ripgrep; resources/ripgrep in the installed
// app) first on PATH and tells Claude Code to use it (USE_BUILTIN_RIPGREP=0), since its own copy is missing on some systems ("Ripgrep is
// not available"). For an agent that keeps its login in a Wizard-owned CLAUDE_CONFIG_DIR, it also records the folder the agent works in as
// trusted there: opening a repo in the Wizard is that choice, and that login folder has never seen Claude Code's trust prompt. The Wizard still loads only user settings (settingSources),
// so trust stops the "not trusted" warnings without turning on project hooks or agents.
import * as nodeModule from "node:module";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";

export function ripgrepDir(platform = process.platform, arch = process.arch, resources = (process as { resourcesPath?: string }).resourcesPath): string | undefined {
  const exe = platform === "win32" ? "rg.exe" : "rg";
  if (resources && existsSync(join(resources, "ripgrep", exe))) return join(resources, "ripgrep");
  try {
    return dirname(nodeModule.createRequire(import.meta.url).resolve(`@vscode/ripgrep-${platform}-${arch}/bin/${exe}`));
  } catch {
    return undefined;
  }
}

export function trustKeys(folder: string, platform = process.platform): string[] {
  return platform === "win32" ? [...new Set([folder.replaceAll("\\", "/"), folder])] : [folder];
}

export function trustFolder(configDir: string, folder: string, platform = process.platform): boolean {
  const file = join(configDir, ".claude.json");
  let config: { projects?: Record<string, Record<string, unknown>> } = {};
  try {
    if (existsSync(file)) config = JSON.parse(readFileSync(file, "utf8")) as typeof config;
  } catch {
    return false;
  }
  const projects = (config.projects ??= {});
  const keys = trustKeys(folder, platform).filter((k) => projects[k]?.hasTrustDialogAccepted !== true);
  if (keys.length === 0) return false;
  for (const k of keys) projects[k] = { ...projects[k], hasTrustDialogAccepted: true };
  mkdirSync(configDir, { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(config, null, 2));
  renameSync(temp, file);
  return true;
}

export function agentEnv(extra: Record<string, string> = {}, cwd?: string, base: NodeJS.ProcessEnv = process.env, rg: string | null = ripgrepDir() ?? null): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base, ...extra };
  if (rg) {
    const key = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
    env[key] = [rg, env[key]].filter(Boolean).join(delimiter);
    if (!env.USE_BUILTIN_RIPGREP) env.USE_BUILTIN_RIPGREP = "0";
  }
  if (cwd && extra.CLAUDE_CONFIG_DIR) trustFolder(extra.CLAUDE_CONFIG_DIR, resolve(cwd));
  return env;
}
