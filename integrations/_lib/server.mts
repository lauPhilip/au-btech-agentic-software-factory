// Shared MCP server for our connectors: each connector lists its tools as a table (name, description, inputs, how to turn the inputs into
// a path, and for systems that read over POST a body the tool builds itself), and this file serves them over MCP. Read tools carry
// readOnlyHint. Write tools (write.mts) are optional and listed under `write` in connector.yaml; `factory integrations verify <name>`
// checks both lists. Inputs are checked before any call is made.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { Get } from "./http.mts";
import { checkArgs, inputSchema, text, type Args, type Input } from "./inputs.mts";
import { callWrite, listWrites, type Writes } from "./write.mts";

export type { Args, Input };

export interface ReadTool {
  name: string;
  description: string;
  inputs?: Record<string, Input>;
  path: (args: Args) => string;
  body?: (args: Args) => unknown;
  shape?: (body: unknown) => unknown;
}

export function readServer(name: string, tools: ReadTool[], get: Get, writes?: Writes): Server {
  const server = new Server({ name, version: "0.1.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: [
      ...tools.map((tool) => ({
        name: tool.name,
        description: `${tool.description} Reads only.`,
        inputSchema: inputSchema(tool.inputs ?? {}),
        annotations: { readOnlyHint: true, openWorldHint: true },
      })),
      ...listWrites(writes),
    ],
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const args = request.params.arguments ?? {};
    const tool = tools.find((t) => t.name === request.params.name);
    if (!tool) return (await callWrite(writes, request.params.name, args)) ?? text(`unknown tool "${request.params.name}"`, true);
    try {
      checkArgs(tool.name, tool.inputs ?? {}, args);
      const body = await get(tool.path(args), tool.body?.(args));
      return text(tool.shape ? tool.shape(body) : body);
    } catch (err) {
      return text((err as Error).message, true);
    }
  });
  return server;
}
