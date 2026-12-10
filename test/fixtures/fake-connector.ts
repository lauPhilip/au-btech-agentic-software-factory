// A tiny MCP server used by the contract check tests. It offers two tools and does nothing else.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const tool = (name: string) => ({ name, inputSchema: { type: "object" as const } });
const server = new Server({ name: "fake", version: "0.1.0" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [tool("fake_list"), tool("fake_create")] }));
await server.connect(new StdioServerTransport());
