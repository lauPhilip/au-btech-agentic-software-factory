// Autonomy map check: validates factory/autonomy.yaml against its JSON schema and flags duplicate zone names.
import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parse } from "yaml";
import type { Violation } from "./commits.js";

export function checkAutonomy(map: unknown, schema: object, source = "factory/autonomy.yaml"): Violation[] {
  const ajv = new Ajv2020({ allErrors: true });
  const validate = ajv.compile(schema);
  const violations: Violation[] = [];
  if (!validate(map)) {
    for (const error of validate.errors ?? []) {
      violations.push({ sha: source, rule: "autonomy-schema", detail: `${error.instancePath || "/"} ${error.message}` });
    }
    return violations;
  }
  const names = (map as { zones: { name: string }[] }).zones.map((z) => z.name);
  for (const name of new Set(names.filter((n, i) => names.indexOf(n) !== i))) {
    violations.push({ sha: source, rule: "autonomy-duplicate-zone", detail: `zone "${name}" is defined more than once` });
  }
  return violations;
}

export function readAutonomy(path = "factory/autonomy.yaml", schemaPath = "factory/autonomy.schema.json"): Violation[] {
  const map = parse(readFileSync(path, "utf8"));
  const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
  return checkAutonomy(map, schema, path);
}
