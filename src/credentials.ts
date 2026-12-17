// Short-lived credentials for connectors and deploy commands. A secret can name a mint command, in the style of AWS credential_process: it
// prints {"value": "...", "expires_at": "<ISO time>"} or just the token. The value goes only to the process that needs it and is never
// written to disk; a connector's mint command also gets its settings and keys in its environment. A mint may also print "keys" (such as a
// rotated refresh token); resolveSecrets hands them to a save callback, and the Wizard keeps only names the connector lists under keys. A token may live at most MAX_MINUTES; a plain
// token counts as living that long. Secrets without a mint command are long-lived and allowed only while a connector is a draft, or with a
// rotate_by date that has not passed.
import { execSync } from "node:child_process";

export const MAX_MINUTES = 60;

export interface Minted {
  value: string;
  expiresAt: Date;
  keys?: Record<string, string>;
}

export type Mint = Record<string, string>;
export type Run = (command: string, cwd: string, env?: Record<string, string>) => string;

const runShell: Run = (command, cwd, env = {}) =>
  execSync(command, { cwd, env: { ...process.env, ...env }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30_000, windowsHide: true });

export function parseMinted(output: string, now = new Date()): Minted {
  const text = output.trim();
  if (!text) throw new Error("the mint command printed nothing");
  const latest = new Date(now.getTime() + MAX_MINUTES * 60_000);
  if (!text.startsWith("{")) return { value: text, expiresAt: latest };
  const json = JSON.parse(text) as { value?: unknown; expires_at?: unknown; keys?: unknown };
  if (typeof json.value !== "string" || !json.value) throw new Error("the mint command printed JSON without a value");
  const expiresAt = typeof json.expires_at === "string" ? new Date(json.expires_at) : latest;
  if (Number.isNaN(expiresAt.getTime())) throw new Error(`expires_at "${String(json.expires_at)}" is not a time`);
  if (expiresAt.getTime() > latest.getTime() + 60_000) throw new Error(`the token lives longer than ${MAX_MINUTES} minutes; mint shorter ones`);
  if (expiresAt.getTime() <= now.getTime()) throw new Error("the token has already expired");
  const keys = Object.entries((json.keys ?? {}) as Record<string, unknown>).filter(([n, v]) => /^[A-Z0-9_]+$/.test(n) && typeof v === "string" && v);
  return keys.length ? { value: json.value, expiresAt, keys: Object.fromEntries(keys) as Record<string, string> } : { value: json.value, expiresAt };
}

export function mintSecret(name: string, command: string, cwd: string, run: Run = runShell, now = new Date(), env: Record<string, string> = {}): Minted {
  try {
    return parseMinted(run(command, cwd, env), now);
  } catch (err) {
    const message = (err as { stderr?: string }).stderr?.trim() || (err as Error).message;
    throw new Error(`could not mint ${name}: ${message.split("\n")[0]}`);
  }
}

export function resolveSecrets(
  names: string[],
  mint: Mint | undefined,
  vault: NodeJS.ProcessEnv,
  cwd: string,
  run: Run = runShell,
  now = new Date(),
  extra: Record<string, string> = {},
  save?: (keys: Record<string, string>) => void,
): { env: Record<string, string>; expiresAt?: Date } {
  const env: Record<string, string> = {};
  let expiresAt: Date | undefined;
  for (const name of names) {
    const command = mint?.[name];
    if (command) {
      const minted = mintSecret(name, command, cwd, run, now, extra);
      env[name] = minted.value;
      if (minted.keys && save) save(minted.keys);
      expiresAt = !expiresAt || minted.expiresAt < expiresAt ? minted.expiresAt : expiresAt;
    } else if (vault[name]) {
      env[name] = vault[name];
    }
  }
  return { env, ...(expiresAt ? { expiresAt } : {}) };
}

export function longLived(
  names: string[],
  mint: Mint | undefined,
  rotateBy: Record<string, string> = {},
  today = new Date().toISOString().slice(0, 10),
): string[] {
  return names.filter((n) => !mint?.[n] && !((rotateBy[n] ?? "") >= today));
}

export function takeSecrets(names: string[], env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const vault: NodeJS.ProcessEnv = {};
  for (const name of new Set(names)) {
    if (env[name] === undefined) continue;
    vault[name] = env[name];
    delete env[name];
  }
  return vault;
}
