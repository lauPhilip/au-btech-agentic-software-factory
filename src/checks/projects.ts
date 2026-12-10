// Project check for Factory Wizard: every factory/projects/<name>/project.yaml matches its schema, has a context.md, names its own folder, and marks exactly one main repo.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parse } from "yaml";
import type { Violation } from "./commits.js";

interface Project {
  name: string;
  repos: { github: string; main?: boolean }[];
}

export function checkProject(folder: string, project: unknown, hasContext: boolean, schema: object, source: string): Violation[] {
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  if (!validate(project)) {
    return (validate.errors ?? []).map((e) => ({ sha: source, rule: "project-schema", detail: `${e.instancePath || "/"} ${e.message}` }));
  }
  const violations: Violation[] = [];
  const p = project as Project;
  if (p.name !== folder) violations.push({ sha: source, rule: "project-name", detail: `name "${p.name}" must match its folder "${folder}"` });
  const mains = p.repos.filter((r) => r.main).length;
  if (p.repos.length > 1 && mains !== 1) violations.push({ sha: source, rule: "project-main-repo", detail: "mark exactly one repo as main" });
  if (!hasContext) violations.push({ sha: source, rule: "project-context", detail: "add a context.md next to project.yaml" });
  return violations;
}

export function readProjectChecks(dir = "factory/projects", schemaPath = "factory/project.schema.json"): Violation[] {
  if (!existsSync(dir)) return [];
  const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => {
      const source = join(dir, d.name, "project.yaml");
      if (!existsSync(source)) return [{ sha: source, rule: "project-schema", detail: "missing project.yaml" }];
      const project = parse(readFileSync(source, "utf8"));
      return checkProject(d.name, project, existsSync(join(dir, d.name, "context.md")), schema, source);
    });
}
