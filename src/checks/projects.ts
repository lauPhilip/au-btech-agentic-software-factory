// Project check for Factory Wizard: every factory/projects/<name>/project.yaml matches its schema, has a context.md, names its own folder, marks exactly one main repo,
// names an agent profile that factory/wizard.yaml has, and only uses connectors that have a module in integrations/.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parse } from "yaml";
import type { Violation } from "./commits.js";

interface Project {
  name: string;
  agent?: string;
  repos: { github: string; main?: boolean }[];
  connectors?: string[];
}

export function checkProject(folder: string, project: unknown, hasContext: boolean, schema: object, source: string, agents = ["claude"], modules?: string[]): Violation[] {
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  if (!validate(project)) {
    return (validate.errors ?? []).map((e) => ({ sha: source, rule: "project-schema", detail: `${e.instancePath || "/"} ${e.message}` }));
  }
  const violations: Violation[] = [];
  const p = project as Project;
  if (p.name !== folder) violations.push({ sha: source, rule: "project-name", detail: `name "${p.name}" must match its folder "${folder}"` });
  const mains = p.repos.filter((r) => r.main).length;
  if (p.repos.length > 1 && mains !== 1) violations.push({ sha: source, rule: "project-main-repo", detail: "mark exactly one repo as main" });
  if (p.agent && !agents.includes(p.agent)) violations.push({ sha: source, rule: "project-agent", detail: `agent "${p.agent}" is not under agents in factory/wizard.yaml` });
  for (const c of p.connectors ?? []) {
    if (modules && !modules.includes(c)) violations.push({ sha: source, rule: "project-connector", detail: `connector "${c}" has no module in integrations/` });
  }
  if (!hasContext) violations.push({ sha: source, rule: "project-context", detail: "add a context.md next to project.yaml" });
  return violations;
}

export function agentNames(wizardPath = "factory/wizard.yaml"): string[] {
  const wizard = existsSync(wizardPath) ? parse(readFileSync(wizardPath, "utf8")) ?? {} : {};
  return ["claude", ...Object.keys(wizard.agents ?? {})];
}

export function connectorNames(root = "integrations"): string[] {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(root, d.name, "connector.yaml")))
    .map((d) => d.name);
}

export function readProjectChecks(dir = "factory/projects", schemaPath = "factory/project.schema.json"): Violation[] {
  if (!existsSync(dir)) return [];
  const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
  const agents = agentNames();
  const modules = connectorNames();
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => {
      const source = join(dir, d.name, "project.yaml");
      if (!existsSync(source)) return [{ sha: source, rule: "project-schema", detail: "missing project.yaml" }];
      const project = parse(readFileSync(source, "utf8"));
      return checkProject(d.name, project, existsSync(join(dir, d.name, "context.md")), schema, source, agents, modules);
    });
}
