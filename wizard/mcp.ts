// Factory Wizard thread tools as a stdio MCP server, started by the lead agent. Each tool call goes over the local tool bridge to the
// Wizard main process, which owns the threads. Env: WIZARD_SOCKET and WIZARD_TOKEN, set by the Wizard when it starts the lead.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { toolClient } from "./server/bridge.ts";
import { TOOLS } from "./server/tools.ts";

const call = toolClient(process.env.WIZARD_SOCKET ?? "", process.env.WIZARD_TOKEN ?? "");
const server = new Server({ name: "wizard", version: "0.1.0" }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: TOOLS }));
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  try {
    const text = await call(request.params.name, request.params.arguments ?? {});
    return { content: [{ type: "text", text }] };
  } catch (err) {
    return { content: [{ type: "text", text: (err as Error).message }], isError: true };
  }
});

await server.connect(new StdioServerTransport());
