// Autonomy map check: validates factory/autonomy.yaml against its JSON schema and flags duplicate zone names.
// Old 0-5 levels (ADR-0005) get a hint with the mode to use: 0 is closed: true, 1-2 manual, 3+ auto.
import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parse } from "yaml";
import type { Violation } from "./commits.js";

type Old = { default_level?: number; zones?: { name?: string; level?: number }[] };

const asMode = (level: number) => (level === 0 ? "closed: true" : level >= 3 ? "mode: auto" : "mode: manual");

function oldLevels(map: Old, source: string): Violation[] {
  const hints: Violation[] = [];
  if (typeof map.default_level === "number") {
    hints.push({ sha: source, rule: "autonomy-level", detail: `default_level: ${map.default_level} is now default_${asMode(Math.max(map.default_level, 1))}` });
  }
  for (const zone of map.zones ?? []) {
    if (typeof zone.level === "number") hints.push({ sha: source, rule: "autonomy-level", detail: `zone "${zone.name}" level: ${zone.level} is now ${asMode(zone.level)}` });
  }
  return hints;
}

export function checkAutonomy(map: unknown, schema: object, source = "factory/autonomy.yaml"): Violation[] {
  const hints = map && typeof map === "object" ? oldLevels(map as Old, source) : [];
  if (hints.length > 0) return hints;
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
