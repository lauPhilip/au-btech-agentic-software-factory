// Connectors per project for the Wizard: turns the connectors a project lists in project.yaml into MCP servers for its lead and threads,
// and adds or removes a connector, which also writes its tool policy to factory/permissions.json so the gate knows each tool's class.
// Adding or removing one from the Store is a person's action and goes in the event log. With a host proxy, each connector gets proxy
// settings so it can only reach its own hosts. Secrets come from the Wizard's vault, or are minted fresh when connector.yaml names a mint
// command; secretNames lists every secret a connector or deploy names, so the Wizard can take them out of the environment agents inherit.
// A connector whose run command is "factory" (a script connector, see src/scripts.ts) runs on the factory CLI that ships with the Wizard.
// trioBlock refuses a thread when the project's connectors form the lethal trio without allow_trio naming a decision record (src/trio.ts).
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse, parseDocument } from "yaml";
import { loadConnector, type Connector } from "../../src/checks/connectors.ts";
import { resolveSecrets } from "../../src/credentials.ts";
import { toolPolicy, type Permissions } from "../../src/integrations.ts";
import { readDecisions } from "../../src/checks/decisions.ts";
import { checkTrio } from "../../src/trio.ts";
import type { Project } from "./projects.ts";
import type { Hub } from "./hub.ts";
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
  env: NodeJS.ProcessEnv = process.env,
  proxy?: Pick<HostProxy, "env">,
): StdioServer[] {
  const root = join(repo, "integrations");
  return (project.connectors ?? [])
    .filter((name) => existsSync(join(root, name, "connector.yaml")))
    .map((name) => {
      const c = loadConnector(name, root);
      const secrets = Object.entries(mintedOrEmpty(c, env, repo)).map(([n, value]) => ({ name: n, value }));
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

function mintedOrEmpty(c: Connector, vault: NodeJS.ProcessEnv, repo: string): Record<string, string> {
  try {
    return resolveSecrets(c.secrets, c.mint, vault, repo).env;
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
        .flatMap((n) => loadConnector(n, root).secrets ?? [])
    : [];
  const delivery = join(repo, "factory/delivery.yaml");
  const envs = existsSync(delivery) ? ((parse(readFileSync(delivery, "utf8")) as { environments?: { secrets?: string[] }[] })?.environments ?? []) : [];
  return [...new Set([...connectors, ...envs.flatMap((e) => e.secrets ?? [])])];
}

export function connectorHosts(repo: string): (name: string) => string[] {
  const root = join(repo, "integrations");
  return (name) => (/^[a-z0-9-]+$/.test(name) && existsSync(join(root, name, "connector.yaml")) ? loadConnector(name, root).hosts : []);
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

export function registerProjectConnector(hub: Hub, repo: string, log: Log): void {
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
