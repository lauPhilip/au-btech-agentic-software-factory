// Settings for the security checks from factory/security.yaml (see rules/security.md). The file is optional: without it the checks use the
// defaults below. secrets.tool pins the secretlint version, so a review sees every upgrade. secrets.skip lists paths the secret scan leaves
// out, such as test fixtures with fake keys; a path that ends in / skips a whole folder. packages sets the rules for new npm packages:
// licences allowed, minimum age of a version in days, minimum weekly downloads for a new direct dependency, registries a package may come
// from, and allow entries (one package, with a reason, an owner and a review_by date) for the reviewed cases that break a rule.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

const SECURITY_FILE = "factory/security.yaml";

interface SecretsConfig {
  tool: string;
  skip: string[];
}

export interface Allow {
  package: string;
  reason: string;
  owner: string;
  review_by: string;
}

export interface PackagesConfig {
  licences: string[];
  min_age_days: number;
  min_weekly_downloads: number;
  registries: string[];
  allow: Allow[];
}

export interface SecurityConfig {
  secrets: SecretsConfig;
  packages: PackagesConfig;
}

const LICENCES = [
  "MIT",
  "ISC",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "0BSD",
  "BlueOak-1.0.0",
  "MPL-2.0",
  "OFL-1.1",
  "CC0-1.0",
  "Unlicense",
  "Python-2.0",
  "CC-BY-4.0",
];

export const DEFAULTS: SecurityConfig = {
  secrets: { tool: "secretlint@14.1.0", skip: [] },
  packages: { licences: LICENCES, min_age_days: 7, min_weekly_downloads: 1000, registries: ["registry.npmjs.org"], allow: [] },
};

const list = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim() !== "") : []);

export function readSecurity(root = "."): SecurityConfig {
  const path = join(root, SECURITY_FILE);
  if (!existsSync(path)) return DEFAULTS;
  const doc = (parse(readFileSync(path, "utf8")) ?? {}) as { secrets?: Partial<SecretsConfig>; packages?: Partial<Record<keyof PackagesConfig, unknown>> };
  const secrets = doc.secrets ?? {};
  const pk = doc.packages ?? {};
  const d = DEFAULTS.packages;
  const num = (v: unknown, fallback: number) => (typeof v === "number" && v >= 0 ? v : fallback);
  return {
    secrets: { tool: typeof secrets.tool === "string" && secrets.tool.trim() ? secrets.tool.trim() : DEFAULTS.secrets.tool, skip: list(secrets.skip) },
    packages: {
      licences: Array.isArray(pk.licences) ? list(pk.licences) : d.licences,
      min_age_days: num(pk.min_age_days, d.min_age_days),
      min_weekly_downloads: num(pk.min_weekly_downloads, d.min_weekly_downloads),
      registries: Array.isArray(pk.registries) ? list(pk.registries) : d.registries,
      allow: Array.isArray(pk.allow) ? (pk.allow as Allow[]).map((a) => (a ?? {}) as Allow) : [],
    },
  };
}

export const skipped = (file: string, skip: string[]) => skip.some((s) => (s.endsWith("/") ? file.startsWith(s) : file === s));
