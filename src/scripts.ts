// Script tools: a connector folder may list scripts in tools.yaml, and the built-in server (scripts-server.ts) offers each one as an MCP tool.
// A script runs without a shell, from the connector folder. Each input must match its pattern (strings) or be a whole number, and fills
// {name} in the run arguments only after that check. Output is cut at 20 KB, and a script that runs past its timeout is stopped.
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parse } from "yaml";

interface ScriptInput {
  type: "string" | "integer";
  description: string;
  pattern?: string;
}

export interface ScriptTool {
  name: string;
  description: string;
  run: string[];
  inputs?: Record<string, ScriptInput>;
  timeout_seconds?: number;
}

export interface ScriptResult {
  text: string;
  isError: boolean;
}

const MAX_OUTPUT = 20_000;
const PLACEHOLDER = /\{([a-z0-9_]+)\}/g;

export function readScriptTools(dir: string, schemaPath = join(dir, "..", "scripts.schema.json")): ScriptTool[] {
  const file = join(dir, "tools.yaml");
  if (!existsSync(file)) throw new Error(`no tools.yaml in ${dir}`);
  const raw = parse(readFileSync(file, "utf8"));
  const validate = new Ajv2020({ allErrors: true }).compile(JSON.parse(readFileSync(schemaPath, "utf8")));
  if (!validate(raw)) throw new Error(`tools.yaml: ${(validate.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message}`).join("; ")}`);
  const tools = (raw as { tools: ScriptTool[] }).tools;
  const names = new Set<string>();
  for (const t of tools) {
    if (names.has(t.name)) throw new Error(`tools.yaml: two tools are named ${t.name}`);
    names.add(t.name);
    const used = t.run.flatMap((a) => [...a.matchAll(PLACEHOLDER)].map((m) => m[1]));
    const unknown = used.find((n) => !t.inputs?.[n]);
    if (unknown) throw new Error(`tools.yaml: ${t.name} uses {${unknown}}, which is not in its inputs`);
    const loose = Object.entries(t.inputs ?? {}).find(([, i]) => i.type === "string" && !i.pattern);
    if (loose) throw new Error(`tools.yaml: ${t.name} input ${loose[0]} needs a pattern`);
  }
  return tools;
}

export function inputSchema(tool: ScriptTool): { type: "object"; properties: Record<string, object>; required: string[] } {
  const inputs = Object.entries(tool.inputs ?? {});
  const properties = Object.fromEntries(
    inputs.map(([n, i]) => [n, { type: i.type, description: i.description, ...(i.pattern ? { pattern: i.pattern } : {}) }]),
  );
  return { type: "object", properties, required: inputs.map(([n]) => n) };
}

export function fillArgs(tool: ScriptTool, args: Record<string, unknown>): string[] {
  const values: Record<string, string> = {};
  for (const [name, input] of Object.entries(tool.inputs ?? {})) {
    const value = args[name];
    if (value === undefined) throw new Error(`${name} is missing`);
    if (input.type === "integer" && !Number.isInteger(value)) throw new Error(`${name} must be a whole number`);
    if (input.type === "string" && (typeof value !== "string" || !new RegExp(`^(?:${input.pattern})$`).test(value)))
      throw new Error(`${name} does not match ${input.pattern}`);
    values[name] = String(value);
  }
  const extra = Object.keys(args).find((n) => !(n in values));
  if (extra) throw new Error(`${extra} is not an input of ${tool.name}`);
  return tool.run.slice(1).map((a) => a.replace(PLACEHOLDER, (_, n: string) => values[n]));
}

const cut = (text: string) => (text.length > MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT)}\n(output cut at 20 KB)` : text);

export function runScript(tool: ScriptTool, args: Record<string, unknown>, cwd: string): Promise<ScriptResult> {
  let argv: string[];
  try {
    argv = fillArgs(tool, args);
  } catch (err) {
    return Promise.resolve({ text: `refused: ${(err as Error).message}`, isError: true });
  }
  const timeout = (tool.timeout_seconds ?? 60) * 1000;
  return new Promise((done) => {
    execFile(tool.run[0], argv, { cwd, timeout, maxBuffer: 10 * MAX_OUTPUT, windowsHide: true }, (err, stdout, stderr) => {
      if (!err) return done({ text: cut(stdout), isError: false });
      const why = (err as { killed?: boolean }).killed ? `stopped after ${timeout / 1000} seconds` : err.message.split("\n")[0];
      done({ text: cut(`${why}\n${stderr || stdout}`.trim()), isError: true });
    });
  });
}
