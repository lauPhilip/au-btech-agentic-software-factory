// Contract check for a connector: starts it with its run command, asks for its tools over MCP, and compares them with connector.yaml.
// Works for connectors in any language, because it only speaks MCP. Only the secrets the connector names, and the machine's proxy and CA
// settings, are passed on.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js";
import { TOOL_CLASSES, type Connector } from "./connectors.js";
import type { Violation } from "./commits.js";

export function compareTools(connector: Connector, offered: string[], source: string): Violation[] {
  const listed = TOOL_CLASSES.flatMap((c) => connector.tools[c]);
  const unlisted = offered.filter((t) => !listed.includes(t));
  const missing = listed.filter((t) => !offered.includes(t));
  return [
    ...unlisted.map((t) => ({ sha: source, rule: "connector-contract", detail: `tool "${t}" is offered but not in connector.yaml` })),
    ...missing.map((t) => ({ sha: source, rule: "connector-contract", detail: `tool "${t}" is in connector.yaml but not offered` })),
  ];
}

const NETWORK = ["HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE"];

const pick = (names: string[]) => Object.fromEntries(names.filter((n) => process.env[n]).map((n) => [n, process.env[n] as string]));

export async function listTools(connector: Connector, cwd = ".", timeoutMs = 60_000): Promise<string[]> {
  const transport = new StdioClientTransport({
    command: connector.run.command,
    args: connector.run.args,
    cwd,
    env: { ...getDefaultEnvironment(), ...pick(NETWORK), ...pick(connector.secrets) },
    stderr: "pipe",
  });
  let said = "";
  transport.stderr?.on("data", (chunk: Buffer) => (said = (said + chunk.toString()).slice(-500)));
  const client = new Client({ name: "factory-contract-check", version: "0.1.0" });
  try {
    await client.connect(transport, { timeout: timeoutMs });
    const { tools } = await client.listTools(undefined, { timeout: timeoutMs });
    return tools.map((t) => t.name);
  } catch (err) {
    const last = said.trim().split("\n").pop();
    throw new Error(last ? `${(err as Error).message} (it said: ${last})` : (err as Error).message);
  } finally {
    await client.close();
  }
}

export async function checkContract(connector: Connector, source: string, cwd = "."): Promise<Violation[]> {
  try {
    return compareTools(connector, await listTools(connector, cwd), source);
  } catch (err) {
    return [{ sha: source, rule: "connector-contract", detail: `could not start the connector: ${(err as Error).message}` }];
  }
}
