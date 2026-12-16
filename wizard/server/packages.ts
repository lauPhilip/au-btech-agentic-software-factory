// Agent packages in the Wizard's own folder: an agent profile that runs `npx <package>@<version>` spends about 0.6 s on every start
// just finding the package, and the first start downloads it. The Wizard installs each pinned package once into its own folder, in the
// background (the default agent when the Wizard opens, any other on its first start), and then starts it with node directly. Until the install is done, and for profiles that are not a pinned npx package, it uses
// the profile as written. A new pin in factory/wizard.yaml is a new folder, so an upgrade installs on the next start.
// Quitting the Wizard stops an install still running; its .part folder is cleared on the next try.
// factory/agents.lock.json holds an npm lockfile per pinned package (made by `npx tsx wizard/agents-lock.ts`). With one, the install is
// `npm ci`, which checks every package's hash, and the folder name carries the lock's hash, so a new lock installs again.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { track, type AgentCommand } from "./runner.ts";

const PINNED = /^(@[a-z0-9._~-]+\/)?[a-z0-9._~-]+@\d+\.\d+\.\d+[\w.+-]*$/i;

export interface Pinned {
  spec: string;
  name: string;
  rest: string[];
  lock?: object;
}

export type Locks = Record<string, object>;

export const LOCKS = "factory/agents.lock.json";

export function readLocks(repo: string): Locks {
  const file = join(repo, LOCKS);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Locks) : {};
}

export function pinnedPackage(agent: AgentCommand, locks: Locks = {}): Pinned | undefined {
  if (agent.command !== "npx") return undefined;
  const at = agent.args.findIndex((a) => !a.startsWith("-"));
  const flags = agent.args.slice(0, Math.max(at, 0));
  if (at < 0 || flags.some((f) => f !== "-y" && f !== "--yes") || !PINNED.test(agent.args[at])) return undefined;
  const spec = agent.args[at];
  const pinned = { spec, name: spec.slice(0, spec.lastIndexOf("@")), rest: agent.args.slice(at + 1) };
  return locks[spec] ? { ...pinned, lock: locks[spec] } : pinned;
}

function folder(dir: string, pinned: Pinned): string {
  const hash = pinned.lock ? `_${createHash("sha256").update(JSON.stringify(pinned.lock)).digest("hex").slice(0, 12)}` : "";
  return join(dir, pinned.spec.replace(/[/@]/g, "_") + hash);
}

function binOf(dir: string, pinned: Pinned): string | undefined {
  const root = join(folder(dir, pinned), "node_modules", pinned.name);
  const file = join(root, "package.json");
  if (!existsSync(file)) return undefined;
  const pkg = JSON.parse(readFileSync(file, "utf8")) as { version?: string; bin?: string | Record<string, string> };
  if (pkg.version !== pinned.spec.slice(pinned.name.length + 1)) return undefined;
  const bins = typeof pkg.bin === "string" ? { [pinned.name.split("/").pop()!]: pkg.bin } : (pkg.bin ?? {});
  const bin = bins[pinned.name.split("/").pop()!] ?? Object.values(bins)[0];
  return bin && existsSync(join(root, bin)) ? join(root, bin) : undefined;
}

export function direct(agent: AgentCommand, dir: string, later: (agent: AgentCommand) => void = () => {}, locks: Locks = {}): AgentCommand {
  const pinned = pinnedPackage(agent, locks);
  const bin = pinned && binOf(dir, pinned);
  if (pinned && !bin) later(agent);
  return bin ? { ...agent, command: "node", args: [bin, ...pinned.rest] } : agent;
}

function npm(args: string[], cwd: string): Promise<boolean> {
  return new Promise((done) => {
    const [command, list] = process.platform === "win32" ? [process.env.ComSpec ?? "cmd.exe", ["/d", "/c", "npm", ...args]] : ["npm", args];
    const child = track(spawn(command, list, { cwd, stdio: "ignore", windowsHide: true }));
    child.on("error", () => done(false));
    child.on("close", (code) => done(code === 0));
  });
}

const busy = new Set<string>();

export async function install(agents: AgentCommand[], dir: string, locks: Locks = {}): Promise<string[]> {
  const done: string[] = [];
  const all = agents
    .map((a) => pinnedPackage(a, locks))
    .filter((p): p is Pinned => Boolean(p))
    .filter((p) => !binOf(dir, p));
  const todo = [...new Map(all.map((p) => [folder(dir, p), p])).entries()];
  for (const [target, pinned] of todo.filter(([t]) => !busy.has(t))) {
    busy.add(target);
    const temp = `${target}.part`;
    rmSync(temp, { recursive: true, force: true });
    mkdirSync(temp, { recursive: true });
    if (pinned.lock) {
      writeFileSync(join(temp, "package.json"), JSON.stringify({ private: true, dependencies: { [pinned.name]: pinned.spec.slice(pinned.name.length + 1) } }));
      writeFileSync(join(temp, "package-lock.json"), JSON.stringify(pinned.lock));
    }
    const args = pinned.lock
      ? ["ci", "--no-audit", "--no-fund"]
      : ["install", "--prefix", temp, "--no-save", "--no-audit", "--no-fund", "--no-package-lock", pinned.spec];
    const ok = await npm(args, temp);
    busy.delete(target);
    if (!ok) {
      rmSync(temp, { recursive: true, force: true });
      continue;
    }
    rmSync(target, { recursive: true, force: true });
    renameSync(temp, target);
    done.push(pinned.spec);
  }
  return done;
}
