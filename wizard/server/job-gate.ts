// The gate for tool jobs (ADR-0008). No person watches a job, so each run is checked on its own: the tool must be listed in its connector's
// connector.yaml, read tools run, write tools run only when the connector's zone in factory/autonomy.yaml is auto, and irreversible or deny
// tools never run. A closed zone runs nothing. jobGate gives the reason a run is refused, or undefined when it may run.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { TOOL_CLASSES, loadConnector, type Connector, type ToolClass } from "../../src/checks/connectors.ts";
import { readAutonomyFile, strictestMode, type AutonomyFile } from "../../src/autonomy.ts";

export interface JobTarget {
  connector: Connector;
  tool: string;
  cls?: ToolClass;
  zone: string;
  mode: "manual" | "auto";
  closed: boolean;
}

export function jobTarget(repo: string, tool: string, map: AutonomyFile = readAutonomyFile(repo)): JobTarget | string {
  const [name, toolName] = tool.split("/");
  if (!existsSync(join(repo, "integrations", name, "connector.yaml"))) return `no connector module "${name}"`;
  const connector = loadConnector(name, join(repo, "integrations"));
  const { zone, mode } = strictestMode(map, [`integrations/${name}/connector.yaml`]);
  const closed = (map.zones ?? []).some((z) => z.name === zone && z.closed === true);
  return { connector, tool: toolName, cls: TOOL_CLASSES.find((c) => connector.tools[c].includes(toolName)), zone, mode, closed };
}

export function jobGate(target: JobTarget): string | undefined {
  if (target.closed) return `zone ${target.zone} is closed`;
  if (!target.cls) return `${target.tool} is not in ${target.connector.name}'s connector.yaml`;
  if (target.cls === "read") return undefined;
  if (target.cls === "write") return target.mode === "auto" ? undefined : `write tool, zone ${target.zone} is ${target.mode}`;
  return `${target.cls} tools never run in a job`;
}
