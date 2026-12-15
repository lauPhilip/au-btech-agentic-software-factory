// Connector check: every integrations/*/connector.yaml validates against its schema and lists each tool in one class only.
// Tags (private_data, untrusted_input; see src/trio.ts) only name listed tools. A reviewed connector gets only short-lived tokens: each secret needs a mint command, and mint may only name listed secrets.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parse } from "yaml";
import type { Violation } from "./commits.js";
import { longLived } from "../credentials.js";

export const TOOL_CLASSES = ["read", "write", "irreversible", "deny"] as const;
type ToolClass = (typeof TOOL_CLASSES)[number];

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
  mint?: Record<string, string>;
  tools: Record<ToolClass, string[]>;
  tags?: { private_data?: string[]; untrusted_input?: string[] };
}

export function checkConnector(connector: unknown, schema: object, source: string): Violation[] {
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  if (!validate(connector)) {
    return (validate.errors ?? []).map((e) => ({ sha: source, rule: "connector-schema", detail: `${e.instancePath || "/"} ${e.message}` }));
  }
  const c = connector as Connector;
  const tools = TOOL_CLASSES.flatMap((k) => c.tools[k]);
  const repeated = new Set(tools.filter((t, i) => tools.indexOf(t) !== i));
  const unknown = Object.keys(c.mint ?? {}).filter((n) => !c.secrets.includes(n));
  const lasting = c.status === "reviewed" ? longLived(c.secrets, c.mint) : [];
  const untagged = Object.values(c.tags ?? {})
    .flat()
    .filter((t) => !tools.includes(t));
  return [
    ...[...repeated].map((t) => ({ sha: source, rule: "connector-tool-class", detail: `tool "${t}" is listed in more than one class` })),
    ...unknown.map((n) => ({ sha: source, rule: "connector-mint", detail: `mint names ${n}, which is not in secrets` })),
    ...untagged.map((t) => ({ sha: source, rule: "connector-tag", detail: `tag names tool "${t}", which is not in tools` })),
    ...lasting.map((n) => ({
      sha: source,
      rule: "connector-long-lived-secret",
      detail: `${n} has no mint command; a reviewed connector only gets short-lived tokens`,
    })),
  ];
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
