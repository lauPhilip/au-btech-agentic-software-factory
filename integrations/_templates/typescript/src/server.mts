// __NAME__ connector: a small MCP server that runs on your own machine and calls only the hosts in connector.yaml.
// Every tool here must be listed in connector.yaml under read, write, irreversible or deny; `factory integrations verify` checks it.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

const BASE = "https://api.example.com";
const token = process.env.__SECRET__ ?? "";

async function get(path: string): Promise<unknown> {
  const response = await fetch(new URL(path, BASE), { headers: { authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${response.statusText}`);
  return response.json();
}

const server = new McpServer({ name: "__NAME__", version: "0.1.0" });

server.registerTool("__TOOL___list_items", { description: "List items. Reads only." }, async () => ({
  content: [{ type: "text", text: JSON.stringify(await get("/items")) }],
}));

await server.connect(new StdioServerTransport());
