// Delivery config: reads factory/delivery.yaml, checks it against factory/delivery.schema.json, and fills in the commands for one deploy.
// Also keeps the last good commit (and the one before) per environment in .factory/delivery/state.json (git-ignored), and decides whether a failed smoke check
// may roll back without a person: only with on_smoke_fail auto and when every zone the change touched is auto (ADR-0005).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parse } from "yaml";
import type { Violation } from "../checks/commits.js";
import { readAutonomyFile, strictestMode } from "../autonomy.js";

export interface Environment {
  name: string;
  before: string[];
  deploy: string;
  smoke: string;
  rollback: string;
  on_smoke_fail: "ask" | "auto";
  secrets: string[];
  mint?: Record<string, string>;
  timeout_minutes: number;
}

export interface Delivery {
  branch: string;
  environments: Environment[];
}

export type State = Record<string, { current: string; previous?: string; at: string }>;

const CONFIG = "factory/delivery.yaml";
const SCHEMA = "factory/delivery.schema.json";
const STATE = ".factory/delivery/state.json";

export function checkDelivery(raw: unknown, schema: object, source = CONFIG): Violation[] {
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  if (validate(raw)) {
    const names = (raw as { environments: { name: string }[] }).environments.map((e) => e.name);
    const twice = names.filter((n, i) => names.indexOf(n) !== i);
    return [...new Set(twice)].map((n) => ({ sha: source, rule: "delivery-duplicate", detail: `environment "${n}" is defined more than once` }));
  }
  return (validate.errors ?? []).map((e) => ({ sha: source, rule: "delivery-schema", detail: `${e.instancePath || "/"} ${e.message}` }));
}

export function readDeliveryCheck(repo = "."): Violation[] {
  if (!existsSync(join(repo, CONFIG))) return [];
  return checkDelivery(parse(readFileSync(join(repo, CONFIG), "utf8")), JSON.parse(readFileSync(join(repo, SCHEMA), "utf8")));
}

export function loadDelivery(repo = "."): Delivery {
  const path = join(repo, CONFIG);
  if (!existsSync(path)) throw new Error(`no ${CONFIG}: copy it from the template and fill in your own commands`);
  const raw = parse(readFileSync(path, "utf8"));
  const problems = checkDelivery(raw, JSON.parse(readFileSync(join(repo, SCHEMA), "utf8")));
  if (problems.length > 0) throw new Error(problems.map((p) => p.detail).join("; "));
  const d = raw as { branch?: string; environments: Partial<Environment>[] };
  return {
    branch: d.branch ?? "main",
    environments: d.environments.map((e) => ({
      before: [],
      on_smoke_fail: "ask",
      secrets: [],
      timeout_minutes: 15,
      ...e,
    })) as Environment[],
  };
}

export function fill(command: string, values: { sha: string; previous?: string; env: string }): string {
  return command.replaceAll("{sha}", values.sha).replaceAll("{previous}", values.previous ?? "").replaceAll("{env}", values.env);
}

export function readState(repo = "."): State {
  const path = join(repo, STATE);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as State) : {};
}

export function saveState(repo: string, env: string, current: string, previous?: string): void {
  const path = join(repo, STATE);
  mkdirSync(dirname(path), { recursive: true });
  const entry = { current, ...(previous && previous !== current ? { previous } : {}), at: new Date().toISOString() };
  writeFileSync(path, `${JSON.stringify({ ...readState(repo), [env]: entry }, null, 2)}\n`);
}

export function mayRollBack(repo: string, env: Environment, previous: string | undefined, sha: string): { auto: boolean; reason: string } {
  if (env.on_smoke_fail !== "auto") return { auto: false, reason: "on_smoke_fail is ask" };
  if (!previous) return { auto: false, reason: "no earlier good deploy to go back to" };
  const files = execFileSync("git", ["-C", repo, "diff", "--name-only", previous, sha], { encoding: "utf8" }).split("\n").filter(Boolean);
  const { mode, zone } = strictestMode(readAutonomyFile(repo), files);
  return mode === "auto" ? { auto: true, reason: "every zone touched is auto" } : { auto: false, reason: `the change touches the manual zone ${zone}` };
}
