// The Wizard's vault for connectors: secrets taken out of its own environment at start (src/credentials.ts takeSecrets), plus what a person
// typed in a Store card's Connect form. Settings (tenant, instance) are saved as plain text; keys are encrypted with the OS secure store
// before they are written to connector-keys.json in the Wizard's own folder, never in the repo. With no secure store a key is not saved,
// but the settings typed with it are.
// values() gives one connector what it may use: only the names its connector.yaml lists under settings, keys and secrets.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Connector } from "../../src/checks/connectors.ts";
import { withDefaults, type Values } from "../../src/connector-settings.ts";

export const NO_KEY_STORE = "This computer has no secure store for keys, so the keys were not saved. Set them in your environment instead.";

export interface SafeStore {
  isEncryptionAvailable(): boolean;
  encryptString(text: string): Buffer;
  decryptString(data: Buffer): string;
}

interface Saved {
  settings: Values;
  keys: Values;
}

export interface KeySummary {
  settings: Values;
  keys: string[];
}

type Shape = Pick<Connector, "name" | "secrets" | "settings" | "keys">;

export class Vault {
  constructor(
    readonly env: NodeJS.ProcessEnv,
    private readonly file?: string,
    private readonly store?: SafeStore,
  ) {}

  save(c: Shape, settings: Values, keys: Values): void {
    const all = this.read();
    const saved = all[c.name] ?? { settings: {}, keys: {} };
    for (const name of Object.keys(c.settings ?? {})) {
      const value = settings[name]?.trim();
      if (value) saved.settings[name] = value;
      else if (value === "") delete saved.settings[name];
    }
    const typed = Object.keys(c.keys ?? {}).filter((name) => keys[name]);
    const locked = typed.length > 0 && !this.store?.isEncryptionAvailable();
    if (!locked) for (const name of typed) saved.keys[name] = this.store!.encryptString(keys[name] as string).toString("base64");
    all[c.name] = saved;
    this.write(all);
    if (locked) throw new Error(NO_KEY_STORE);
  }

  forget(name: string): void {
    const all = this.read();
    delete all[name];
    this.write(all);
  }

  summary(c: Shape): KeySummary {
    const saved = this.read()[c.name];
    return { settings: withDefaults(c.settings, saved?.settings ?? {}), keys: Object.keys(saved?.keys ?? {}) };
  }

  settings(c: Shape): Values {
    return withDefaults(c.settings, { ...this.pick(Object.keys(c.settings ?? {})), ...(this.read()[c.name]?.settings ?? {}) });
  }

  values(c: Shape): Values {
    const saved = this.read()[c.name]?.keys ?? {};
    const keys = Object.fromEntries(Object.entries(saved).map(([n, v]) => [n, this.store!.decryptString(Buffer.from(v, "base64"))]));
    return { ...this.pick([...c.secrets, ...Object.keys(c.keys ?? {})]), ...this.settings(c), ...keys };
  }

  private pick(names: string[]): Values {
    return Object.fromEntries(names.filter((n) => this.env[n]).map((n) => [n, this.env[n] as string]));
  }

  private read(): Record<string, Saved> {
    if (!this.file || !existsSync(this.file)) return {};
    return JSON.parse(readFileSync(this.file, "utf8")) as Record<string, Saved>;
  }

  private write(all: Record<string, Saved>): void {
    if (!this.file) throw new Error("this Wizard has no place to save connector keys");
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, `${JSON.stringify(all, null, 2)}\n`);
  }
}
