// Adds a connector module to the agent configuration: its MCP server goes in .mcp.json, its tool policy in factory/permissions.json.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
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
    command: "npx",
    args: ["-y", `${c.server.package}@${c.server.version}`],
    env: Object.fromEntries(c.server.secrets.map((s) => [s, `\${${s}}`])),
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
