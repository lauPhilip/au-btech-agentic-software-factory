// Production signals connector: a small MCP server with one read tool, signals_list_alerts, that reads firing alerts from Alertmanager
// (API v2) at --url and returns them as signals. It runs on your own machine and calls only the hosts in connector.yaml.
// A signal keeps only the fingerprint, name, severity, summary, start time and allow-listed labels. Raw payloads, other annotations and
// every other label are dropped, so no customer data leaves the alert system. The server only starts when run directly, so tests can import it.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { pathToFileURL } from "node:url";

export interface Alert {
  fingerprint: string;
  startsAt: string;
  labels: Record<string, string>;
  annotations?: Record<string, string>;
  status?: { state?: string };
}

export interface Signal {
  fingerprint: string;
  name: string;
  severity: string;
  summary: string;
  startsAt: string;
  labels: Record<string, string>;
}

export const KEEP = ["environment", "env", "service", "job", "team"];

export function toSignals(alerts: Alert[]): Signal[] {
  return alerts
    .filter((a) => (a.status?.state ?? "active") === "active")
    .map((a) => ({
      fingerprint: a.fingerprint,
      name: a.labels.alertname ?? "unnamed alert",
      severity: a.labels.severity ?? "unknown",
      summary: (a.annotations?.summary ?? "").slice(0, 300),
      startsAt: a.startsAt,
      labels: Object.fromEntries(KEEP.filter((k) => a.labels[k]).map((k) => [k, a.labels[k]])),
    }));
}

export function alertsUrl(base: string): URL {
  const url = new URL("/api/v2/alerts", base);
  for (const [k, v] of Object.entries({ active: "true", silenced: "false", inhibited: "false" })) url.searchParams.set(k, v);
  return url;
}

const at = process.argv.indexOf("--url");
const base = at > 0 ? process.argv[at + 1] : "";
const token = process.env.SIGNALS_TOKEN ?? "";

async function alerts(): Promise<Alert[]> {
  if (!base) throw new Error("start the connector with --url <your Alertmanager>");
  const response = await fetch(alertsUrl(base), { headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (!response.ok) throw new Error(`alerts: ${response.status} ${response.statusText}`);
  return (await response.json()) as Alert[];
}

async function serve(): Promise<void> {
  const server = new McpServer({ name: "signals", version: "0.1.0" });
  server.registerTool("signals_list_alerts", { description: "List firing production alerts as signals. Reads only." }, async () => ({
    content: [{ type: "text", text: JSON.stringify(toSignals(await alerts())) }],
  }));
  await server.connect(new StdioServerTransport());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await serve();
