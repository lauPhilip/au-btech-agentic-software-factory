// Connector check: every integrations/*/connector.yaml validates against its schema and lists each tool in one class only.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parse } from "yaml";
import type { Violation } from "./commits.js";

export const TOOL_CLASSES = ["read", "write", "irreversible", "deny"] as const;
export type ToolClass = (typeof TOOL_CLASSES)[number];

export interface Connector {
  name: string;
  description: string;
  owner: string;
  environment: "sandbox" | "test";
  status: "draft" | "reviewed";
  run: { command: string; args: string[] };
  source?: string;
  hosts: string[];
  secrets: string[];
  tools: Record<ToolClass, string[]>;
}

export function checkConnector(connector: unknown, schema: object, source: string): Violation[] {
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  if (!validate(connector)) {
    return (validate.errors ?? []).map((e) => ({ sha: source, rule: "connector-schema", detail: `${e.instancePath || "/"} ${e.message}` }));
  }
  const tools = TOOL_CLASSES.flatMap((c) => (connector as Connector).tools[c]);
  const repeated = new Set(tools.filter((t, i) => tools.indexOf(t) !== i));
  return [...repeated].map((t) => ({ sha: source, rule: "connector-tool-class", detail: `tool "${t}" is listed in more than one class` }));
}

export function loadConnector(name: string, root = "integrations"): Connector {
  return parse(readFileSync(join(root, name, "connector.yaml"), "utf8")) as Connector;
}

export function readConnectors(root = "integrations"): Violation[] {
  if (!existsSync(root)) return [];
  const schema = JSON.parse(readFileSync(join(root, "connector.schema.json"), "utf8"));
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(root, d.name, "connector.yaml")))
    .flatMap((d) => checkConnector(loadConnector(d.name, root), schema, join(root, d.name, "connector.yaml")));
}
