// Settings for the security checks from factory/security.yaml (see rules/security.md). The file is optional: without it the checks use the
// defaults below. secrets.tool pins the secretlint version, so a review sees every upgrade. secrets.skip lists paths the secret scan leaves
// out, such as test fixtures with fake keys; a path that ends in / skips a whole folder.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

const SECURITY_FILE = "factory/security.yaml";

interface SecretsConfig {
  tool: string;
  skip: string[];
}

export interface SecurityConfig {
  secrets: SecretsConfig;
}

export const DEFAULTS: SecurityConfig = {
  secrets: { tool: "secretlint@14.1.0", skip: [] },
};

const list = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim() !== "") : []);

export function readSecurity(root = "."): SecurityConfig {
  const path = join(root, SECURITY_FILE);
  if (!existsSync(path)) return DEFAULTS;
  const doc = (parse(readFileSync(path, "utf8")) ?? {}) as { secrets?: Partial<SecretsConfig> };
  const secrets = doc.secrets ?? {};
  return {
    secrets: {
      tool: typeof secrets.tool === "string" && secrets.tool.trim() ? secrets.tool.trim() : DEFAULTS.secrets.tool,
      skip: list(secrets.skip),
    },
  };
}

export const skipped = (file: string, skip: string[]) => skip.some((s) => (s.endsWith("/") ? file.startsWith(s) : file === s));
