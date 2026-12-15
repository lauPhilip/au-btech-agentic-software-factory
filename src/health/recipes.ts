// Dead-code tool recipes per stack, for `factory init`: when a repo has no factory/health/tools.yaml, it gets one with the tools that fit
// what is in the repo. Knip for package.json (JavaScript, TypeScript), Vulture through uvx for Python, and the free .NET analyzers IDE0051
// and IDE0052 through dotnet build for C#. The repo's own entry points and exceptions still need a person; see rules/code-health.md.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";

export interface HealthTool {
  name: string;
  run: string;
  format?: "knip" | "lines";
  match?: string;
}

export const RECIPES: Record<string, HealthTool> = {
  knip: { name: "knip", run: "npx -y knip@6.56.0 --reporter json --no-exit-code", format: "knip" },
  vulture: { name: "vulture", run: "uvx vulture@2.14 . --min-confidence 60 --exclude .venv,node_modules" },
  dotnet: { name: "dotnet", run: "dotnet build -nologo -p:EnforceCodeStyleInBuild=true -p:TreatWarningsAsErrors=false", match: "IDE005[12]" },
};

export function toolsFor(dir: string): HealthTool[] {
  const top = existsSync(dir) ? readdirSync(dir) : [];
  const has = (re: RegExp) => top.some((f) => re.test(f));
  return [
    ...(has(/^package\.json$/) ? [RECIPES.knip] : []),
    ...(has(/^(pyproject\.toml|requirements.*\.txt|setup\.py)$/) ? [RECIPES.vulture] : []),
    ...(has(/\.(sln|slnx|csproj)$/) ? [RECIPES.dotnet] : []),
  ];
}

export function writeTools(dir: string): string | undefined {
  const file = "factory/health/tools.yaml";
  const tools = toolsFor(dir);
  if (existsSync(join(dir, file)) || tools.length === 0) return undefined;
  mkdirSync(join(dir, "factory/health"), { recursive: true });
  const head = "# Dead-code tools that `factory health` runs from the repo root, picked by factory init. See rules/code-health.md.\n";
  writeFileSync(join(dir, file), head + stringify({ tools }));
  return file;
}

export const keepLines = (text: string, match?: string): string =>
  match
    ? text
        .split(/\r?\n/)
        .filter((l) => new RegExp(match).test(l))
        .join("\n")
    : text;
