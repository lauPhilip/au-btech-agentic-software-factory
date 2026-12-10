// Production signals connector: a small MCP server with one read tool, signals_list_alerts, that reads firing alerts from Alertmanager
// (API v2) at --url and returns them as signals (see alerts.mts). It runs on your own machine and calls only the hosts in connector.yaml.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { alertsUrl, toSignals, type Alert } from "./alerts.mts";

const at = process.argv.indexOf("--url");
const base = at > 0 ? process.argv[at + 1] : "";
const token = process.env.SIGNALS_TOKEN ?? "";

async function alerts(): Promise<Alert[]> {
  if (!base) throw new Error("start the connector with --url <your Alertmanager>");
  const response = await fetch(alertsUrl(base), { headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (!response.ok) throw new Error(`alerts: ${response.status} ${response.statusText}`);
  return (await response.json()) as Alert[];
}

const server = new McpServer({ name: "signals", version: "0.1.0" });

server.registerTool("signals_list_alerts", { description: "List firing production alerts as signals. Reads only." }, async () => ({
  content: [{ type: "text", text: JSON.stringify(toSignals(await alerts())) }],
}));

await server.connect(new StdioServerTransport());
