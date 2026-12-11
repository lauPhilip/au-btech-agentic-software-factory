// Intent check: factory/intent.yaml matches factory/intent.schema.json, every bet names a goal that exists, and review_by is not in the past.
// The file is optional; a repo without one gets no violations, so adopters can add it when they are ready.
import { existsSync, readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parse } from "yaml";
import type { Violation } from "./commits.js";

export interface Intent {
  owner: string;
  approved_by: string;
  review_by: string;
  goals: { name: string; metric: string; target?: string }[];
  bets: { name: string; why: string; goal?: string }[];
  principles: string[];
  non_goals: string[];
  risk_appetite: "low" | "medium" | "high";
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function checkIntent(raw: unknown, schema: object, source = "factory/intent.yaml", now = today()): Violation[] {
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  if (!validate(raw)) return (validate.errors ?? []).map((e) => ({ sha: source, rule: "intent-schema", detail: `${e.instancePath || "/"} ${e.message}` }));
  const intent = raw as Intent;
  const goals = intent.goals.map((g) => g.name);
  const violations: Violation[] = intent.bets
    .filter((b) => b.goal && !goals.includes(b.goal))
    .map((b) => ({ sha: source, rule: "intent-goal", detail: `bet "${b.name}" names goal "${b.goal}", which is not under goals` }));
  if (intent.review_by < now) violations.push({ sha: source, rule: "intent-review", detail: `review_by ${intent.review_by} has passed; the owner should look at it again` });
  return violations;
}

export function readIntent(path = "factory/intent.yaml"): Intent | undefined {
  return existsSync(path) ? (parse(readFileSync(path, "utf8")) as Intent) : undefined;
}

export function readIntentCheck(path = "factory/intent.yaml", schemaPath = "factory/intent.schema.json"): Violation[] {
  if (!existsSync(path)) return [];
  return checkIntent(parse(readFileSync(path, "utf8")), JSON.parse(readFileSync(schemaPath, "utf8")), path);
}
