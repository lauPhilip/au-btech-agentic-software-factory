// Connector check: every integrations/*/connector.yaml validates against its schema and lists each tool in one class only.
// Tags (private_data, untrusted_input; see src/trio.ts) only name listed tools. A reviewed connector gets only short-lived tokens: each secret needs a mint command,
// or a rotate_by date that has not passed, and mint may only name listed secrets. ${NAME} in hosts and mint must name a setting, and check must be a read tool.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parse } from "yaml";
import type { Violation } from "./commits.js";
import { longLived } from "../credentials.js";
import { placeholders } from "../connector-settings.js";

export const TOOL_CLASSES = ["read", "write", "irreversible", "deny"] as const;
export type ToolClass = (typeof TOOL_CLASSES)[number];

export interface Field {
  label: string;
  help?: string;
  default?: string;
}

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
  settings?: Record<string, Field>;
  keys?: Record<string, Field>;
  rotate_by?: Record<string, string>;
  check?: string;
  tools: Record<ToolClass, string[]>;
  tags?: { private_data?: string[]; untrusted_input?: string[] };
}

export function checkConnector(connector: unknown, schema: object, source: string, today = new Date().toISOString().slice(0, 10)): Violation[] {
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  if (!validate(connector)) {
    return (validate.errors ?? []).map((e) => ({ sha: source, rule: "connector-schema", detail: `${e.instancePath || "/"} ${e.message}` }));
  }
  const c = connector as Connector;
  const tools = TOOL_CLASSES.flatMap((k) => c.tools[k]);
  const repeated = new Set(tools.filter((t, i) => tools.indexOf(t) !== i));
  const unknown = Object.keys(c.mint ?? {}).filter((n) => !c.secrets.includes(n));
  const lasting = c.status === "reviewed" ? longLived(c.secrets, c.mint, c.rotate_by, today) : [];
  const unset = [...c.hosts, ...Object.values(c.mint ?? {})].flatMap(placeholders).filter((n, i, all) => !c.settings?.[n] && all.indexOf(n) === i);
  const stale = Object.keys(c.rotate_by ?? {}).filter((n) => !c.secrets.includes(n));
  const check = c.check && !c.tools.read.includes(c.check) ? [c.check] : [];
  const untagged = Object.values(c.tags ?? {})
    .flat()
    .filter((t) => !tools.includes(t));
  return [
    ...[...repeated].map((t) => ({ sha: source, rule: "connector-tool-class", detail: `tool "${t}" is listed in more than one class` })),
    ...unknown.map((n) => ({ sha: source, rule: "connector-mint", detail: `mint names ${n}, which is not in secrets` })),
    ...untagged.map((t) => ({ sha: source, rule: "connector-tag", detail: `tag names tool "${t}", which is not in tools` })),
    ...lasting.map((n) => ({ sha: source, rule: "connector-long-lived-secret", detail: `${n} has no mint command or a rotate_by date that has passed` })),
    ...unset.map((n) => ({ sha: source, rule: "connector-setting", detail: `\${${n}} is used, but ${n} is not in settings` })),
    ...stale.map((n) => ({ sha: source, rule: "connector-rotate", detail: `rotate_by names ${n}, which is not in secrets` })),
    ...check.map((t) => ({ sha: source, rule: "connector-check", detail: `check names "${t}", which is not a read tool` })),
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
