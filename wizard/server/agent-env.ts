// Env for every agent the Wizard starts. Puts the ripgrep that ships with the Wizard (@vscode/ripgrep; resources/ripgrep in the installed
// app) first on PATH and tells Claude Code to use it (USE_BUILTIN_RIPGREP=0), since its own copy is missing on some systems. Opening a repo
// in the Wizard is the choice to trust it, and the Wizard-owned login folders have never seen an agent's trust prompt, so: for Claude Code
// (CLAUDE_CONFIG_DIR) the folder is recorded as trusted in .claude.json; for Gemini CLI (GEMINI_CLI_HOME) GEMINI_CLI_TRUST_WORKSPACE=true is
// set, and its settings.json gets tools.useRipgrep false, because Gemini only runs an rg from its own folder or Program Files and otherwise
// prints "Ripgrep is not available" and uses its own grep anyway. The Wizard loads only Claude's user settings (settingSources), so trust
// stops the "not trusted" warnings without turning on project hooks or agents there. Settings someone already chose are kept.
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

function editJson<T>(file: string, change: (data: T) => boolean): boolean {
  let data = {} as T;
  try {
    if (existsSync(file)) data = JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return false;
  }
  if (!change(data)) return false;
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(data, null, 2));
  renameSync(temp, file);
  return true;
}

export function trustFolder(configDir: string, folder: string, platform = process.platform): boolean {
  return editJson<{ projects?: Record<string, Record<string, unknown>> }>(join(configDir, ".claude.json"), (config) => {
    const projects = (config.projects ??= {});
    const keys = trustKeys(folder, platform).filter((k) => projects[k]?.hasTrustDialogAccepted !== true);
    for (const k of keys) projects[k] = { ...projects[k], hasTrustDialogAccepted: true };
    return keys.length > 0;
  });
}

export function geminiGrep(home: string): boolean {
  return editJson<{ tools?: Record<string, unknown> }>(join(home, ".gemini", "settings.json"), (settings) => {
    if ((settings.tools ??= {}).useRipgrep !== undefined) return false;
    settings.tools.useRipgrep = false;
    return true;
  });
}

export function agentEnv(extra: Record<string, string> = {}, cwd?: string, base: NodeJS.ProcessEnv = process.env, rg: string | null = ripgrepDir() ?? null): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base, ...extra };
  if (rg) {
    const key = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
    env[key] = [rg, env[key]].filter(Boolean).join(delimiter);
    if (!env.USE_BUILTIN_RIPGREP) env.USE_BUILTIN_RIPGREP = "0";
  }
  if (cwd && extra.CLAUDE_CONFIG_DIR) trustFolder(extra.CLAUDE_CONFIG_DIR, resolve(cwd));
  if (cwd && extra.GEMINI_CLI_HOME) {
    if (!env.GEMINI_CLI_TRUST_WORKSPACE) env.GEMINI_CLI_TRUST_WORKSPACE = "true";
    geminiGrep(extra.GEMINI_CLI_HOME);
  }
  return env;
}
