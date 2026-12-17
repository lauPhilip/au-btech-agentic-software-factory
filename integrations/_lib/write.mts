// Write tools for our connectors: each one is a table row (name, inputs, POST, PATCH or PUT, path and JSON body) served next to the read
// tools. Every write sits under `write` in connector.yaml, so the Wizard asks a person before each call. On top of that, writes stay
// off until the person sets the connector's writes setting (such as JIRA_WRITES) to "on" in the Connect form, for a test or sandbox
// account only. While it is off, or when an input is wrong, the call stops here and never reaches the network.
import type { Method, Send } from "./http.mts";
import { checkArgs, inputSchema, text, type Args, type Input } from "./inputs.mts";

export interface WriteTool {
  name: string;
  description: string;
  inputs: Record<string, Input>;
  method: Method;
  path: (args: Args) => string;
  body: (args: Args) => unknown;
  shape?: (body: unknown) => unknown;
  updates?: boolean;
}

export interface Writes {
  tools: WriteTool[];
  send: Send;
  setting: string;
  on: boolean;
}

export const writesOn = (env: Record<string, string | undefined>, setting: string) => env[setting]?.trim().toLowerCase() === "on";

export function listWrites(writes?: Writes) {
  return (writes?.tools ?? []).map((tool) => ({
    name: tool.name,
    description: `${tool.description} Changes data: use a test or sandbox account. A person approves each call.`,
    inputSchema: inputSchema(tool.inputs),
    annotations: { readOnlyHint: false, destructiveHint: tool.updates === true, idempotentHint: tool.method === "PATCH", openWorldHint: true },
  }));
}

export async function callWrite(writes: Writes | undefined, name: string, args: Args) {
  const tool = writes?.tools.find((t) => t.name === name);
  if (!writes || !tool) return undefined;
  if (!writes.on) return text(`writes are off: set ${writes.setting} to on in the Connect form, for a test or sandbox account only`, true);
  try {
    checkArgs(tool.name, tool.inputs, args);
    const body = await writes.send(tool.method, tool.path(args), tool.body(args));
    return text(tool.shape ? tool.shape(body) : body);
  } catch (err) {
    return text((err as Error).message, true);
  }
}
