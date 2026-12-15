// Hides the console window of every process the Wizard starts. On Windows the Wizard is a GUI app with no console of its own, so each
// console child (git, gh, npx, an agent) opens a terminal window unless it is started with windowsHide. Imported first in wizard/main.ts,
// it sets that default on node:child_process for the whole Electron main process before any module starts a process, so no spawn can
// forget it. A caller that passes windowsHide: false still gets a window. Promisified exec and execFile keep their { stdout, stderr } result.
// It also sets GIT_OPTIONAL_LOCKS=0, so the Wizard's own git status and git diff never take a worktree's index.lock. Without it, an agent's
// git commit could fail with "index.lock: File exists" while the Wizard looked at the same worktree (seen on CI).
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { promisify } from "node:util";

const STARTERS = ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork"] as const;
const HIDDEN = Symbol.for("factory.hiddenConsoles");

type Starter = ((...args: unknown[]) => unknown) & { [promisify.custom]?: (...args: unknown[]) => unknown };
export type Starters = Record<(typeof STARTERS)[number], Starter> & { [HIDDEN]?: true };

const isOptions = (value: unknown) => typeof value === "object" && value !== null && !Array.isArray(value);

export function hiddenArgs(args: unknown[]): unknown[] {
  const at = Array.isArray(args[1]) ? 2 : 1;
  const out = [...args];
  if (isOptions(out[at])) out[at] = { windowsHide: true, ...(out[at] as object) };
  else if (out[at] === undefined || out[at] === null) out[at] = { windowsHide: true };
  else if (typeof out[at] === "function") out.splice(at, 0, { windowsHide: true });
  return out;
}

export function hideConsoleWindows(target: Starters): void {
  if (target[HIDDEN]) return;
  for (const name of STARTERS) {
    const original = target[name];
    const hidden: Starter = (...args) => original.apply(target, hiddenArgs(args));
    const custom = original[promisify.custom];
    if (custom) hidden[promisify.custom] = (...args) => custom.apply(target, hiddenArgs(args));
    target[name] = hidden;
  }
  target[HIDDEN] = true;
}

if (process.versions.electron) {
  process.env.GIT_OPTIONAL_LOCKS = "0";
  hideConsoleWindows(childProcess as unknown as Starters);
  syncBuiltinESMExports();
}
