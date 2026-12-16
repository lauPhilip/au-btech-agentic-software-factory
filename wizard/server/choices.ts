// Machine-local agent choices for the Wizard: the model you picked for each agent and your API keys, saved in the Wizard's own folder on
// this machine, never in the repo. Keys are encrypted with the OS secure store before they are written, and put into the agent's env when it starts.
// With no secure store (e.g. Linux without a keyring) a key is not saved and the Wizard says so; it is never written as plain text.
// It uses Electron's async secure store; a key the store asks to re-encrypt (rotated OS key) is saved again.
// Each agent with home_env keeps its login in its own folder next to this file, apart from the CLI and other apps. Signing out deletes those
// folders and the keys; model picks stay.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Agents } from "./agents.ts";
import type { Hub } from "./hub.ts";

export const NO_STORE = "This computer has no secure store for keys, so the key was not saved. Set the agent's API key in your environment instead.";

export interface Crypt {
  encrypt(text: string): Promise<string>;
  decrypt(text: string): Promise<{ result: string; shouldReEncrypt: boolean }>;
}

export interface SecureStore {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(text: string): Promise<Buffer>;
  decryptStringAsync(data: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>;
}

export function storeCrypt(store: SecureStore): Crypt {
  return {
    encrypt: async (text) => {
      if (!(await store.isAsyncEncryptionAvailable())) throw new Error(NO_STORE);
      return (await store.encryptStringAsync(text)).toString("base64");
    },
    decrypt: (text) => store.decryptStringAsync(Buffer.from(text, "base64")),
  };
}

interface Saved {
  models: Record<string, string>;
  keys: Record<string, string>;
}

export class AgentChoices {
  private readonly base = new WeakMap<object, Record<string, string>>();

  constructor(
    private readonly file: string,
    private readonly crypt: Crypt,
  ) {}

  read(): Saved {
    if (!existsSync(this.file)) return { models: {}, keys: {} };
    const saved = JSON.parse(readFileSync(this.file, "utf8")) as Partial<Saved>;
    return { models: saved.models ?? {}, keys: saved.keys ?? {} };
  }

  setModel(agent: string, model: string): void {
    const saved = this.read();
    if (model) saved.models[agent] = model;
    else delete saved.models[agent];
    this.write(saved);
  }

  async setKey(agent: string, key: string): Promise<void> {
    const saved = this.read();
    if (key) saved.keys[agent] = await this.crypt.encrypt(key);
    else delete saved.keys[agent];
    this.write(saved);
  }

  async apply(agents: Agents): Promise<void> {
    const { models, keys } = this.read();
    const plain = await this.decryptAll(keys);
    for (const [name, profile] of Object.entries(agents.profiles)) {
      const base = this.base.get(profile) ?? { ...profile.env };
      this.base.set(profile, base);
      const env = { ...base };
      if (profile.modelEnv && models[name]) env[profile.modelEnv] = models[name];
      if (profile.keyEnv && plain[name]) env[profile.keyEnv] = plain[name];
      if (profile.homeEnv) {
        mkdirSync(this.home(name), { recursive: true });
        env[profile.homeEnv] = this.home(name);
      }
      profile.env = env;
    }
  }

  async signOut(agents: Agents): Promise<void> {
    rmSync(join(dirname(this.file), "agent-homes"), { recursive: true, force: true });
    this.write({ ...this.read(), keys: {} });
    await this.apply(agents);
  }

  home(agent: string): string {
    return join(dirname(this.file), "agent-homes", agent);
  }

  summary(): { models: Record<string, string>; keys: string[] } {
    const { models, keys } = this.read();
    return { models, keys: Object.keys(keys) };
  }

  private async decryptAll(keys: Record<string, string>): Promise<Record<string, string>> {
    const plain: Record<string, string> = {};
    const stale: string[] = [];
    for (const [name, data] of Object.entries(keys)) {
      const out = await this.crypt.decrypt(data).catch(() => undefined);
      if (!out) continue;
      plain[name] = out.result;
      if (out.shouldReEncrypt) stale.push(name);
    }
    for (const name of stale) await this.setKey(name, plain[name]).catch(() => undefined);
    return plain;
  }

  private write(saved: Saved): void {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, `${JSON.stringify(saved, null, 2)}\n`);
  }
}

export function registerChoices(hub: Hub, choices: AgentChoices, agents: Agents): void {
  const field = (data: unknown, key: string) => String((data as Record<string, unknown> | undefined)?.[key] ?? "");
  const done = async (reply: (e: { type: string; data: unknown }) => void) => {
    await choices.apply(agents);
    reply({ type: "choices", data: choices.summary() });
  };
  hub.on("choices.get", (_e, reply) => reply({ type: "choices", data: choices.summary() }));
  hub.on("agents.model", (e, reply) => (choices.setModel(field(e.data, "name"), field(e.data, "model")), void done(reply)));
  const saveKey = async (data: unknown, reply: (e: { type: string; data: unknown }) => void) => {
    try {
      await choices.setKey(field(data, "name"), field(data, "key"));
      await done(reply);
    } catch (err) {
      reply({ type: "error", data: (err as Error).message });
    }
  };
  hub.on("agents.key", (e, reply) => void saveKey(e.data, reply));
}
