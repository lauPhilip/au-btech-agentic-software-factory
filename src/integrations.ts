// Adds a connector module to the agent configuration: its MCP server goes in .mcp.json, its tool policy in factory/permissions.json.
// Also makes a new connector folder from a language template in integrations/_templates/, with the Copier owner when the repo has one.
import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadConnector, readConnectors, type Connector } from "./checks/connectors.js";

export interface McpConfig {
  mcpServers: Record<string, { command: string; args: string[]; env: Record<string, string> }>;
}

export interface Policy {
  allow: string[];
  ask: string[];
  approval: string[];
  deny: string[];
}

export type Permissions = Record<string, Policy & { owner: string }>;

const qualify = (server: string, tools: string[]) => tools.map((t) => `mcp__${server}__${t}`);

export function serverEntry(c: Connector): McpConfig["mcpServers"][string] {
  return {
    command: c.run.command,
    args: c.run.args,
    env: Object.fromEntries(c.secrets.map((s) => [s, `\${${s}}`])),
  };
}

export function toolPolicy(c: Connector): Policy {
  return {
    allow: qualify(c.name, c.tools.read),
    ask: qualify(c.name, c.tools.write),
    approval: qualify(c.name, c.tools.irreversible),
    deny: qualify(c.name, c.tools.deny),
  };
}

function readJson<T>(path: string, fallback: T): T {
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : fallback;
}

export function addIntegration(name: string, mcpPath = ".mcp.json", permissionsPath = "factory/permissions.json"): string[] {
  const problems = readConnectors().filter((v) => v.sha.includes(`/${name}/`));
  if (problems.length > 0) return problems.map((v) => `[${v.rule}] ${v.detail}`);
  const connector = loadConnector(name);

  const mcp = readJson<McpConfig>(mcpPath, { mcpServers: {} });
  mcp.mcpServers[connector.name] = serverEntry(connector);
  writeFileSync(mcpPath, `${JSON.stringify(mcp, null, 2)}\n`);

  const permissions = readJson<Permissions>(permissionsPath, {});
  permissions[connector.name] = { owner: connector.owner, ...toolPolicy(connector) };
  writeFileSync(permissionsPath, `${JSON.stringify(permissions, null, 2)}\n`);
  return [];
}

function copierOwner(dir = "."): string | undefined {
  const path = join(dir, ".copier-answers.yml");
  return existsSync(path) ? /^owner:\s*['"]?(@[^'"\s]+)/m.exec(readFileSync(path, "utf8"))?.[1] : undefined;
}

export function newIntegration(name: string, template = "typescript", root = "integrations", owner = copierOwner()): string[] {
  if (!/^[a-z0-9-]+$/.test(name)) return [`name "${name}" may only use a-z, 0-9 and -`];
  const from = join(root, "_templates", template);
  const to = join(root, name);
  if (!existsSync(from)) return [`no template "${template}" in ${root}/_templates/`];
  if (existsSync(to)) return [`${to} already exists`];
  cpSync(from, to, { recursive: true });
  const fill = (text: string) =>
    (owner ? text.replace(/^owner: .*$/m, `owner: "${owner}"`) : text)
      .replaceAll("__TOOL__", name.replaceAll("-", "_"))
      .replaceAll("__SECRET__", `${name.replaceAll("-", "_").toUpperCase()}_TOKEN`)
      .replaceAll("__NAME__", name);
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
  for (const file of walk(to)) writeFileSync(file, fill(readFileSync(file, "utf8")));
  return [];
}
