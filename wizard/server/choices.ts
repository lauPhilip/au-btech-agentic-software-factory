// Machine-local agent choices for the Wizard: the model you picked for each agent and your API keys, saved in the Wizard's own folder on
// this machine, never in the repo. Keys are encrypted with the OS secure store before they are written, and put into the agent's env when it starts.
// With no secure store (e.g. Linux without a keyring) a key is not saved and the Wizard says so; it is never written as plain text.
// Each agent with home_env keeps its login in its own folder next to this file, apart from the CLI and other apps. Signing out deletes those
// folders and the keys; model picks stay.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Agents } from "./agents.ts";
import type { Hub } from "./hub.ts";

export const NO_STORE = "This computer has no secure store for keys, so the key was not saved. Set the agent's API key in your environment instead.";

export interface Crypt {
  encrypt(text: string): string;
  decrypt(text: string): string;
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

  setKey(agent: string, key: string): void {
    const saved = this.read();
    if (key) saved.keys[agent] = this.crypt.encrypt(key);
    else delete saved.keys[agent];
    this.write(saved);
  }

  apply(agents: Agents): void {
    const { models, keys } = this.read();
    for (const [name, profile] of Object.entries(agents.profiles)) {
      const base = this.base.get(profile) ?? { ...profile.env };
      this.base.set(profile, base);
      const env = { ...base };
      if (profile.modelEnv && models[name]) env[profile.modelEnv] = models[name];
      if (profile.keyEnv && keys[name]) env[profile.keyEnv] = this.crypt.decrypt(keys[name]);
      if (profile.homeEnv) {
        mkdirSync(this.home(name), { recursive: true });
        env[profile.homeEnv] = this.home(name);
      }
      profile.env = env;
    }
  }

  signOut(agents: Agents): void {
    rmSync(join(dirname(this.file), "agent-homes"), { recursive: true, force: true });
    this.write({ ...this.read(), keys: {} });
    this.apply(agents);
  }

  home(agent: string): string {
    return join(dirname(this.file), "agent-homes", agent);
  }

  summary(): { models: Record<string, string>; keys: string[] } {
    const { models, keys } = this.read();
    return { models, keys: Object.keys(keys) };
  }

  private write(saved: Saved): void {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, `${JSON.stringify(saved, null, 2)}\n`);
  }
}

export function registerChoices(hub: Hub, choices: AgentChoices, agents: Agents): void {
  const field = (data: unknown, key: string) => String((data as Record<string, unknown> | undefined)?.[key] ?? "");
  const done = (reply: (e: { type: string; data: unknown }) => void) => {
    choices.apply(agents);
    reply({ type: "choices", data: choices.summary() });
  };
  hub.on("choices.get", (_e, reply) => reply({ type: "choices", data: choices.summary() }));
  hub.on("agents.model", (e, reply) => (choices.setModel(field(e.data, "name"), field(e.data, "model")), done(reply)));
  hub.on("agents.key", (e, reply) => {
    try {
      choices.setKey(field(e.data, "name"), field(e.data, "key"));
      done(reply);
    } catch (err) {
      reply({ type: "error", data: (err as Error).message });
    }
  });
}
