// Connectors per project for the Wizard: turns the connectors a project lists in project.yaml into MCP servers for its lead and threads,
// and adds or removes a connector, which also writes its tool policy to factory/permissions.json so the gate knows each tool's class.
// Adding or removing one from the Store is a person's action and goes in the event log. With a host proxy, each connector gets proxy
// settings so it can only reach its own hosts. Settings, keys and secrets come from the Wizard's vault (keys.ts), or are minted fresh when connector.yaml names
// a mint command, with ${NAME} filled from settings (keys a mint hands back, such as a rotated refresh token, are saved if listed); secretNames lists every secret a connector or deploy names, so the Wizard can take them out of the environment
// agents inherit. The Store's Connect form saves settings and keys through connector.keys and connector.save, and logs connector.connected.
// connector.test starts one connector the way a thread would (vault, mint, host proxy) and calls its check tool, a harmless read.
// A connector whose run command is "factory" (a script connector, see src/scripts.ts) runs on the factory CLI that ships with the Wizard.
// trioBlock refuses a thread when the project's connectors form the lethal trio without allow_trio naming a decision record (src/trio.ts).
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js";
import { join } from "node:path";
import { parse, parseDocument } from "yaml";
import { loadConnector, type Connector } from "../../src/checks/connectors.ts";
import { resolveSecrets } from "../../src/credentials.ts";
import { fill, fillHosts } from "../../src/connector-settings.ts";
import { Vault } from "./keys.ts";
import { toolPolicy, type Permissions } from "../../src/integrations.ts";
import { readDecisions } from "../../src/checks/decisions.ts";
import { checkTrio } from "../../src/trio.ts";
import type { Project } from "./projects.ts";
import type { DeskEvent, Hub } from "./hub.ts";
import type { Log } from "./log.ts";
import type { HostProxy } from "./proxy.ts";
import { BUNDLED_CLI } from "./checks.ts";

export interface StdioServer {
  name: string;
  command: string;
  args: string[];
  env: { name: string; value: string }[];
}

export function projectServers(
  repo: string,
  project: Pick<Project, "connectors">,
  env: Vault | NodeJS.ProcessEnv = process.env,
  proxy?: Pick<HostProxy, "env">,
): StdioServer[] {
  const vault = env instanceof Vault ? env : new Vault(env);
  const root = join(repo, "integrations");
  return (project.connectors ?? [])
    .filter((name) => existsSync(join(root, name, "connector.yaml")))
    .map((name) => {
      const c = loadConnector(name, root);
      const secrets = Object.entries(mintedOrEmpty(c, vault, repo)).map(([n, value]) => ({ name: n, value }));
      return { name: c.name, ...runOf(c), env: [...secrets, ...(proxy?.env(c.name) ?? []), ...runOf(c).env] };
    });
}

export function runOf(c: Pick<Connector, "run">, cli = BUNDLED_CLI): Omit<StdioServer, "name"> {
  if (c.run.command !== "factory") return { command: c.run.command, args: c.run.args, env: [] };
  return { command: process.execPath, args: [cli, ...c.run.args], env: [{ name: "ELECTRON_RUN_AS_NODE", value: "1" }] };
}

export function trioBlock(repo: string, project: Pick<Project, "name" | "connectors"> & { allow_trio?: string }): string | undefined {
  const root = join(repo, "integrations");
  const connectors = (project.connectors ?? []).filter((n) => existsSync(join(root, n, "connector.yaml"))).map((n) => loadConnector(n, root));
  const decisions = readDecisions(join(repo, "factory/decisions")).map((d) => String(d.meta?.id ?? ""));
  const found = checkTrio(project, connectors, decisions, "")[0];
  return found && `lethal trio: ${found.detail}`;
}

function mintedOrEmpty(c: Connector, vault: Vault, repo: string): Record<string, string> {
  try {
    const settings = vault.settings(c);
    const values = vault.values(c);
    const mint = Object.fromEntries(Object.entries(c.mint ?? {}).map(([n, command]) => [n, fill(command, settings)]));
    const save = (keys: Record<string, string>) => vault.save(c, {}, Object.fromEntries(Object.entries(keys).filter(([n]) => n in (c.keys ?? {}))));
    return { ...settings, ...resolveSecrets(c.secrets, mint, values, repo, undefined, undefined, values, save).env };
  } catch (err) {
    console.error(`connector ${c.name}: ${(err as Error).message}`);
    return {};
  }
}

export function secretNames(repo: string): string[] {
  const root = join(repo, "integrations");
  const connectors = existsSync(root)
    ? readdirSync(root)
        .filter((n) => existsSync(join(root, n, "connector.yaml")))
        .flatMap((n) => {
          const c = loadConnector(n, root);
          return [...(c.secrets ?? []), ...Object.keys(c.keys ?? {})];
        })
    : [];
  const delivery = join(repo, "factory/delivery.yaml");
  const envs = existsSync(delivery) ? ((parse(readFileSync(delivery, "utf8")) as { environments?: { secrets?: string[] }[] })?.environments ?? []) : [];
  return [...new Set([...connectors, ...envs.flatMap((e) => e.secrets ?? [])])];
}

export function connectorHosts(repo: string, vault = new Vault({})): (name: string) => string[] {
  const root = join(repo, "integrations");
  return (name) => {
    if (!/^[a-z0-9-]+$/.test(name) || !existsSync(join(root, name, "connector.yaml"))) return [];
    const c = loadConnector(name, root);
    try {
      return fillHosts(c.hosts, vault.settings(c));
    } catch {
      return [];
    }
  };
}

export function setConnector(repo: string, projectName: string, connector: string, on: boolean): string[] {
  const file = join(repo, "factory/projects", projectName, "project.yaml");
  if (on && !existsSync(join(repo, "integrations", connector, "connector.yaml"))) throw new Error(`no connector module "${connector}"`);
  const doc = parseDocument(readFileSync(file, "utf8"));
  const list = ((doc.get("connectors") as { toJSON(): string[] } | undefined)?.toJSON() ?? []).filter((c) => c !== connector);
  const next = on ? [...list, connector].sort() : list;
  if (next.length > 0) doc.set("connectors", next);
  else doc.delete("connectors");
  writeFileSync(file, doc.toString());
  if (on) writePolicy(repo, connector);
  return next;
}

function writePolicy(repo: string, name: string): void {
  const path = join(repo, "factory/permissions.json");
  const permissions: Permissions = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  const c = loadConnector(name, join(repo, "integrations"));
  permissions[name] = { owner: c.owner, ...toolPolicy(c) };
  writeFileSync(path, `${JSON.stringify(permissions, null, 2)}\n`);
}

export function keySummaries(repo: string, vault: Vault): Record<string, ReturnType<Vault["summary"]>> {
  const root = join(repo, "integrations");
  if (!existsSync(root)) return {};
  const names = readdirSync(root).filter((n) => !n.startsWith("_") && existsSync(join(root, n, "connector.yaml")));
  return Object.fromEntries(names.map((n) => [n, vault.summary(loadConnector(n, root))]));
}

export async function testConnector(server: StdioServer, check: string, cwd: string, timeoutMs = 60_000): Promise<{ ok: boolean; text: string }> {
  const env = { ...getDefaultEnvironment(), ...Object.fromEntries(server.env.map((e) => [e.name, e.value])) };
  const client = new Client({ name: "factory-wizard-test", version: "0.1.0" });
  try {
    await client.connect(new StdioClientTransport({ command: server.command, args: server.args, cwd, env, stderr: "ignore" }), { timeout: timeoutMs });
    const result = (await client.callTool({ name: check, arguments: {} }, undefined, { timeout: timeoutMs })) as {
      content?: { text?: string }[];
      isError?: boolean;
    };
    const text = (result.content ?? [])
      .map((c) => c.text ?? "")
      .join(" ")
      .trim();
    return { ok: !result.isError, text: text.length > 300 ? `${text.slice(0, 300)}…` : text };
  } catch (err) {
    return { ok: false, text: `could not start the connector: ${(err as Error).message}` };
  } finally {
    await client.close();
  }
}

function registerKeys(hub: Hub, repo: string, log: Log, vault: Vault, proxy?: Promise<Pick<HostProxy, "env">>): void {
  const run = async (connector: string): Promise<DeskEvent> => {
    const c =
      /^[a-z0-9-]+$/.test(connector) && existsSync(join(repo, "integrations", connector, "connector.yaml"))
        ? loadConnector(connector, join(repo, "integrations"))
        : undefined;
    if (!c?.check) return { type: "error", data: `connector "${connector}" has no check tool` };
    const [server] = projectServers(repo, { connectors: [c.name] }, vault, proxy ? await proxy : undefined);
    return { type: "connector.tested", data: { connector: c.name, ...(await testConnector(server, c.check, repo)) } };
  };
  hub.on("connector.test", (e, reply) => void run(String((e.data as { connector?: string } | undefined)?.connector)).then(reply));
  hub.on("connector.keys", (_e, reply) => reply({ type: "connector.keys", data: keySummaries(repo, vault) }));
  hub.on("connector.save", (e, reply) => {
    const { connector, settings, keys } = (e.data ?? {}) as { connector?: string; settings?: Record<string, string>; keys?: Record<string, string> };
    try {
      if (!/^[a-z0-9-]+$/.test(String(connector))) throw new Error(`no connector module "${connector}"`);
      const c = loadConnector(String(connector), join(repo, "integrations"));
      vault.save(c, settings ?? {}, keys ?? {});
      const typed = Object.keys(c.keys ?? {}).filter((n) => keys?.[n]);
      log(
        `connector-${c.name}`,
        "connector.connected",
        { connector: c.name, settings: Object.keys(settings ?? {}), keys: typed },
        { actor: "human", source: "store" },
      );
      reply({ type: "connector.keys", data: keySummaries(repo, vault) });
    } catch (err) {
      reply({ type: "error", data: (err as Error).message });
    }
  });
}

export function registerProjectConnector(hub: Hub, repo: string, log: Log, vault?: Vault, proxy?: Promise<Pick<HostProxy, "env">>): void {
  if (vault) registerKeys(hub, repo, log, vault, proxy);
  hub.on("project.connector", (e, reply) => {
    const { name, connector, on } = (e.data ?? {}) as { name?: string; connector?: string; on?: boolean };
    try {
      const connectors = setConnector(repo, String(name), String(connector), on === true);
      log(`project-${name}`, on ? "connector.added" : "connector.removed", { project: name, connector }, { actor: "human", source: "store" });
      reply({ type: "project.connector", data: { name, connectors } });
    } catch (err) {
      reply({ type: "error", data: (err as Error).message });
    }
  });
}
