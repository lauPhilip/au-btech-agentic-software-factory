// Shared read-only MCP server for our connectors: each connector lists its tools as a table (name, description, inputs, and how to turn
// the inputs into a path, and for systems that read over POST a body), and this file serves them over MCP with readOnlyHint. The tool builds
// the whole body; the agent only fills in values. Every tool here must also sit under `read` in the
// connector's connector.yaml; `factory integrations verify <name>` checks that. Inputs are checked before any call is made.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { Get } from "./http.mts";

export type Args = Record<string, unknown>;
export type Input = { type: "string" | "integer"; description: string; required?: boolean; max?: number };

export interface ReadTool {
  name: string;
  description: string;
  inputs?: Record<string, Input>;
  path: (args: Args) => string;
  body?: (args: Args) => unknown;
  shape?: (body: unknown) => unknown;
}

function checkArgs(tool: ReadTool, args: Args): Args {
  for (const [key, input] of Object.entries(tool.inputs ?? {})) {
    const value = args[key];
    if (value === undefined || value === "") {
      if (input.required) throw new Error(`${tool.name} needs "${key}"`);
      continue;
    }
    if (input.type === "integer" && (!Number.isInteger(value) || (value as number) < 0)) throw new Error(`"${key}" must be a whole number`);
    if (input.type === "integer" && input.max && (value as number) > input.max) throw new Error(`"${key}" may be at most ${input.max}`);
    if (input.type === "string" && typeof value !== "string") throw new Error(`"${key}" must be a text`);
  }
  return args;
}

const text = (value: unknown, isError = false) => ({
  content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value) }],
  isError,
});

export function readServer(name: string, tools: ReadTool[], get: Get): Server {
  const server = new Server({ name, version: "0.1.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: tools.map((tool) => ({
      name: tool.name,
      description: `${tool.description} Reads only.`,
      inputSchema: {
        type: "object" as const,
        properties: Object.fromEntries(Object.entries(tool.inputs ?? {}).map(([k, i]) => [k, { type: i.type, description: i.description }])),
        required: Object.entries(tool.inputs ?? {})
          .filter(([, i]) => i.required)
          .map(([k]) => k),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const tool = tools.find((t) => t.name === request.params.name);
    if (!tool) return text(`unknown tool "${request.params.name}"`, true);
    try {
      const args = checkArgs(tool, request.params.arguments ?? {});
      const body = await get(tool.path(args), tool.body?.(args));
      return text(tool.shape ? tool.shape(body) : body);
    } catch (err) {
      return text((err as Error).message, true);
    }
  });
  return server;
}
