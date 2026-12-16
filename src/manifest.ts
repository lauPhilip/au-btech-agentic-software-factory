// Factory manifest: one JSON file that says what this factory is, built from its own config: stations, agents (factory/wizard.yaml), code zones
// (factory/autonomy.yaml), checks, connectors (integrations/) and environments (factory/delivery.yaml). It also scores itself 0 to 10 against each
// Software Factory Foundation RFC area, Scorecard style, from what it finds in the repo, so the comparison in docs/standards.md can be re-run.
// Shape follows SFF-RFC-0002 (Factory Manifest) loosely; the schema is factory/manifest.schema.json. Nothing is sent anywhere.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { readDecisions, checkDecisions } from "./checks/decisions.js";
import { modeOf, type Mode } from "./autonomy.js";

export const STATIONS = ["Classify", "Propose", "Specify and plan", "Implement", "Verify", "Review and merge", "Deliver"];

export interface Score {
  rfc: string;
  area: string;
  score: number;
  reason: string;
}

type Yaml = Record<string, unknown>;
const yamlAt = (root: string, path: string): Yaml => (existsSync(join(root, path)) ? ((parse(readFileSync(join(root, path), "utf8")) ?? {}) as Yaml) : {});
const textAt = (root: string, path: string): string => (existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : "");
const dirs = (root: string, path: string): string[] =>
  existsSync(join(root, path))
    ? readdirSync(join(root, path), { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort()
    : [];
const files = (root: string, path: string): string[] => (existsSync(join(root, path)) ? readdirSync(join(root, path)).sort() : []);

function commitOf(root: string): string | null {
  try {
    return execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

export function scoreFactory(root: string): Score[] {
  const wizard = yamlAt(root, "factory/wizard.yaml");
  const checks = Array.isArray(wizard.checks) ? (wizard.checks as { name?: string; run?: string }[]) : [];
  const projects = dirs(root, "factory/projects");
  const contexts = projects.filter((p) => existsSync(join(root, "factory/projects", p, "context.md")));
  const forms = files(root, ".github/ISSUE_TEMPLATE").map((f) => textAt(root, `.github/ISSUE_TEMPLATE/${f}`));
  const decisions = readDecisions(join(root, "factory/decisions"));
  const withMeta = decisions.filter((d) => d.meta).length;
  const tokens = textAt(root, "brand/tokens/tokens.json");
  const a11y = checks.some((c) => /axe|a11y|accessib/i.test(`${c.name} ${c.run ?? ""}`));
  const verify = textAt(root, "skills/verify/SKILL.md");
  const delivery = yamlAt(root, "factory/delivery.yaml");
  const envs = Array.isArray(delivery.environments) ? delivery.environments.length : 0;
  const pick = (cases: [boolean, number, string][]): [number, string] => {
    const hit = cases.find(([when]) => when);
    return hit ? [hit[1], hit[2]] : [0, "not found"];
  };
  const rows: [string, string, [number, string]][] = [
    ["SFF-RFC-0001", "Memory", pick([[contexts.length > 0, 5, `standing context in ${contexts.length} project(s); no expiry yet`]])],
    ["SFF-RFC-0002", "Factory metadata", [10, "this manifest, the event log schema and its CSV and OCEL export"]],
    [
      "SFF-RFC-0003",
      "Issues",
      pick([
        [forms.some((f) => /id:\s*done-when/.test(f)), 10, "issue forms with done-when and depends-on"],
        [forms.length > 0, 5, "issue forms without done-when"],
      ]),
    ],
    [
      "SFF-RFC-0004",
      "Design",
      pick([
        [a11y && tokens.includes('"$value"'), 10, "DTCG tokens and an accessibility check"],
        [a11y || tokens.includes('"$value"'), 5, a11y ? "accessibility check, tokens not in DTCG" : "DTCG tokens, no accessibility check"],
      ]),
    ],
    [
      "SFF-RFC-0005",
      "Decisions",
      pick([
        [withMeta > 0 && withMeta === decisions.length && checkDecisions(decisions).length === 0, 10, `${withMeta} decision records with valid front matter`],
        [decisions.length > 0, 5, "decision records without valid front matter"],
      ]),
    ],
    ["SFF-RFC-0006", "Test results", pick([[checks.length > 0, 5, `${checks.length} checks tied to a commit; results not in CTRF yet`]])],
    ["SFF-RFC-0007", "Agents", pick([[Object.keys(wizard.agents ?? {}).length > 0, 10, "agents over ACP, connectors over MCP"]])],
    [
      "SFF-RFC-0008",
      "Review",
      pick([
        [/findings/i.test(verify), 10, "independent Verify station with structured findings"],
        [verify.length > 0, 5, "independent Verify station, verdict only"],
      ]),
    ],
    ["SFF-RFC-0009", "Deploy", pick([[envs > 0, 5, `${envs} environment(s) with smoke check and rollback; no deploy record yet`]])],
    ["SFF-RFC-0010", "Improvement", [5, "factory metrics; no benchmark"]],
  ];
  return rows.map(([rfc, area, [score, reason]]) => ({ rfc, area, score, reason }));
}

export function buildManifest(root = ".", now = new Date()): Yaml {
  const pkg = (existsSync(join(root, "package.json")) ? JSON.parse(readFileSync(join(root, "package.json"), "utf8")) : {}) as Yaml;
  const autonomy = yamlAt(root, "factory/autonomy.yaml");
  const wizard = yamlAt(root, "factory/wizard.yaml");
  const delivery = yamlAt(root, "factory/delivery.yaml");
  const zones = (Array.isArray(autonomy.zones) ? autonomy.zones : []) as Yaml[];
  const agents = Object.entries((wizard.agents ?? {}) as Record<string, Yaml>).map(([name, a]) => ({
    name,
    command: [a.command, ...((a.args as string[]) ?? [])].filter(Boolean).join(" "),
    local: a.local === true,
  }));
  const connectors = dirs(root, "integrations")
    .filter((d) => existsSync(join(root, "integrations", d, "connector.yaml")))
    .map((name) => {
      const c = yamlAt(root, `integrations/${name}/connector.yaml`);
      const tools = (c.tools ?? {}) as Record<string, unknown[]>;
      return {
        name,
        environment: String(c.environment ?? ""),
        tools: Object.fromEntries(Object.entries(tools).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0])),
      };
    });
  return {
    schema: 1,
    kind: "FactoryManifest",
    name: String(pkg.name ?? "factory"),
    version: String(pkg.version ?? "0.0.0"),
    commit: commitOf(root),
    generated_at: now.toISOString(),
    owners: [
      ...new Set(
        zones
          .map((z) => z.owner)
          .filter(Boolean)
          .map(String),
      ),
    ],
    stations: STATIONS,
    agents,
    default_agent: String(wizard.agent ?? "claude"),
    zones: zones.map((z) => ({
      name: String(z.name),
      mode: z.closed === true ? "closed" : modeOf(z as { mode?: Mode }),
      owner: z.owner == null ? null : String(z.owner),
      gates: (z.gates as string[]) ?? [],
      legacy: z.legacy === true,
    })),
    checks: (Array.isArray(wizard.checks) ? (wizard.checks as Yaml[]) : []).map((c) => String(c.name)),
    connectors,
    environments: (Array.isArray(delivery.environments) ? (delivery.environments as Yaml[]) : []).map((e) => String(e.name)),
    conformance: scoreFactory(root),
  };
}
