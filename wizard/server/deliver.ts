// Deliver station in the Wizard: shows each environment in factory/delivery.yaml with the commit it runs and the commit waiting on the
// branch, and runs a deploy or a rollback when a person presses the button. Agents have no tool for this. When a smoke check fails and the
// zones do not allow an automatic rollback, the person gets a yes/no card. The work itself is the shared runner in src/delivery/.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadDelivery, readState } from "../../src/delivery/config.ts";
import { deliver, rollBack, type DeliverResult, type Exec } from "../../src/delivery/run.ts";
import type { Hub } from "./hub.ts";

export interface EnvironmentView {
  name: string;
  current?: string;
  previous?: string;
  at?: string;
  waiting?: string;
  auto: boolean;
}

export interface DeliverView {
  environments: EnvironmentView[];
  error?: string;
}

function git(repo: string, args: string[]): string {
  try {
    return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

export function deliverView(repo: string): DeliverView {
  if (!existsSync(join(repo, "factory/delivery.yaml"))) return { environments: [], error: "No factory/delivery.yaml yet. Copy it from the template and fill in your own deploy commands." };
  try {
    const config = loadDelivery(repo);
    const head = git(repo, ["rev-parse", "--verify", `${config.branch}^{commit}`]);
    const state = readState(repo);
    return {
      environments: config.environments.map((e) => {
        const s = state[e.name];
        return { name: e.name, ...s, ...(head && head !== s?.current ? { waiting: head } : {}), auto: e.on_smoke_fail === "auto" };
      }),
    };
  } catch (err) {
    return { environments: [], error: (err as Error).message };
  }
}

export function registerDeliver(hub: Hub, repo: string, exec?: Exec, vault: NodeJS.ProcessEnv = process.env): void {
  const asks = new Map<string, (yes: boolean) => void>();
  const running = new Set<string>();
  const person = git(repo, ["config", "user.name"]) || "wizard user";
  const send = () => hub.broadcast({ type: "deliver", data: deliverView(repo) });
  const finish = (env: string, work: Promise<DeliverResult>) =>
    void work
      .then((result) => hub.broadcast({ type: "deliver.result", data: result }))
      .catch((err: Error) => hub.broadcast({ type: "deliver.result", data: { env, ok: false, steps: [], reason: err.message } }))
      .finally(() => (asks.delete(env), running.delete(env), send()));
  const ask = (env: string) => (question: string) =>
    new Promise<boolean>((answer) => {
      asks.set(env, answer);
      hub.broadcast({ type: "deliver.ask", data: { env, question } });
    });
  hub.on("deliver.get", (_e, reply) => reply({ type: "deliver", data: deliverView(repo) }));
  hub.on("deliver.run", (e) => {
    const env = String((e.data as { env?: string } | undefined)?.env ?? "");
    if (running.has(env)) return;
    running.add(env);
    hub.broadcast({ type: "deliver.running", data: { env } });
    finish(env, deliver({ repo, env, by: person, ask: ask(env), vault, ...(exec ? { exec } : {}) }));
  });
  hub.on("deliver.rollback", (e) => {
    const env = String((e.data as { env?: string } | undefined)?.env ?? "");
    if (running.has(env)) return;
    running.add(env);
    hub.broadcast({ type: "deliver.running", data: { env } });
    finish(env, rollBack({ repo, env, by: person, vault, ...(exec ? { exec } : {}) }));
  });
  hub.on("deliver.answer", (e) => {
    const { env, yes } = (e.data ?? {}) as { env?: string; yes?: boolean };
    asks.get(String(env))?.(yes === true);
    asks.delete(String(env));
  });
}
