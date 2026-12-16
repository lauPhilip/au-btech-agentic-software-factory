// Built-in MCP server for script tools, started by `factory integrations serve <name>`. It reads integrations/<name>/tools.yaml, offers
// one tool per script, and runs a script only after its inputs pass their checks (see scripts.ts). It returns when the client closes the connection.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { inputSchema, readScriptTools, runScript } from "./scripts.js";

export async function serveScripts(dir: string): Promise<void> {
  const tools = readScriptTools(dir);
  const server = new Server({ name: "factory-scripts", version: "0.1.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: inputSchema(t) })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const tool = tools.find((t) => t.name === request.params.name);
    if (!tool) return { content: [{ type: "text", text: `no tool ${request.params.name}` }], isError: true };
    const result = await runScript(tool, request.params.arguments ?? {}, dir);
    return { content: [{ type: "text", text: result.text }], isError: result.isError };
  });
  const closed = new Promise<void>((done) => (server.onclose = done));
  await server.connect(new StdioServerTransport());
  await closed;
}
