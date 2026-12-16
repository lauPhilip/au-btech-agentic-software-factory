// The installed Wizard, started from the Mac Dock or a Linux menu, gets a short PATH without Homebrew, nvm or ~/.local/bin, so node, npx, git
// and gh look missing. fixPath asks the login shell for its PATH once at start (as VS Code does), with a 3 s limit, and puts it in front of
// the PATH the app has, without repeats. If the shell gives nothing, the usual Homebrew and /usr/local folders go first instead.
// Windows and runs from a checkout keep their PATH. The markers keep shell banners and prompts out of the answer.
import { execFileSync } from "node:child_process";

const MARK = "__FACTORY_WIZARD_ENV__";
const FALLBACK: Record<string, string[]> = { darwin: ["/opt/homebrew/bin", "/usr/local/bin"], linux: ["/usr/local/bin"] };

export type Run = (shell: string, args: string[], env: NodeJS.ProcessEnv) => string;

const run: Run = (shell, args, env) =>
  execFileSync(shell, args, { encoding: "utf8", timeout: 3000, stdio: ["ignore", "pipe", "ignore"], env: { ...env, DISABLE_AUTO_UPDATE: "true" } });

export function readShellPath(shell: string, env: NodeJS.ProcessEnv = process.env, exec: Run = run): string | undefined {
  try {
    const out = exec(shell, ["-ilc", `echo ${MARK}; command env; echo ${MARK}`], env);
    const inside = out.split(MARK)[1] ?? "";
    return (
      inside
        .split("\n")
        .find((line) => line.startsWith("PATH="))
        ?.slice(5)
        .trim() || undefined
    );
  } catch {
    return undefined;
  }
}

export function mergePath(...parts: (string | undefined)[]): string {
  const dirs = parts.flatMap((part) => (part ?? "").split(":")).filter(Boolean);
  return [...new Set(dirs)].join(":");
}

export function fixPath(packaged: boolean, env: NodeJS.ProcessEnv = process.env, platform = process.platform, exec: Run = run): boolean {
  if (!packaged || platform === "win32") return false;
  const shell = env.SHELL || (platform === "darwin" ? "/bin/zsh" : "/bin/sh");
  const found = readShellPath(shell, env, exec) ?? (FALLBACK[platform] ?? []).join(":");
  const merged = mergePath(found, env.PATH);
  if (merged === env.PATH) return false;
  env.PATH = merged;
  return true;
}
