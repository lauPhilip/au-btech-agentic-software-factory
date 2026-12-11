// Verify findings as data: the verifier ends its answer with one "Finding:" line per problem, and the Wizard reads them into records and a
// SARIF 2.1.0 file (.factory/results/<commit>-verify.sarif.json), the format SFF-RFC-0008 (structured review output) must convert to.
// Line format: Finding: <severity> <category> <file>[:<line>] <what is wrong> [Fix: <suggested fix>]
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const SEVERITIES = ["info", "minor", "major", "blocker"] as const;
export const CATEGORIES = ["bug", "security", "performance", "test", "docs", "style", "other"] as const;
export type Severity = (typeof SEVERITIES)[number];

export interface Finding {
  id: string;
  severity: Severity;
  category: string;
  file: string;
  line?: number;
  message: string;
  fix?: string;
  status: "open";
}

const LINE = new RegExp(`^\\W*finding\\W*\\s*(${SEVERITIES.join("|")})\\s+(${CATEGORIES.join("|")})\\s+([^\\s:]+?)(?::(\\d+))?\\s+(.+)$`, "i");

export function parseFindings(reply: string): Finding[] {
  const found: Finding[] = [];
  for (const raw of reply.split("\n")) {
    const m = LINE.exec(raw.trim().replace(/^[-*]\s+/, ""));
    if (!m) continue;
    const [message, fix] = m[5].split(/\s+Fix:\s+/i);
    const file = m[3].replace(/^`|`$/g, "");
    const category = m[2].toLowerCase();
    const id = createHash("sha1").update(`${category}|${file}|${message.trim()}`).digest("hex").slice(0, 16);
    const finding: Finding = { id, severity: m[1].toLowerCase() as Severity, category, file, message: message.trim(), status: "open" };
    if (m[4]) finding.line = Number(m[4]);
    if (fix?.trim()) finding.fix = fix.trim();
    found.push(finding);
  }
  return found;
}

export function countFindings(findings: Finding[]): Record<Severity, number> {
  return Object.fromEntries(SEVERITIES.map((s) => [s, findings.filter((f) => f.severity === s).length])) as Record<Severity, number>;
}

const LEVEL: Record<Severity, string> = { blocker: "error", major: "error", minor: "warning", info: "note" };

export function toSarif(commit: string, findings: Finding[]): object {
  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: { driver: { name: "factory-verify", informationUri: "https://github.com/lauPhilip/au-btech-agentic-software-factory/blob/main/skills/verify/SKILL.md", rules: CATEGORIES.map((id) => ({ id })) } },
        versionControlProvenance: [{ repositoryUri: ".", revisionId: commit }],
        results: findings.map((f) => ({
          ruleId: f.category,
          level: LEVEL[f.severity],
          message: { text: f.message },
          locations: [{ physicalLocation: { artifactLocation: { uri: f.file }, ...(f.line ? { region: { startLine: f.line } } : {}) } }],
          partialFingerprints: { "factoryFinding/v1": f.id },
          ...(f.fix ? { fixes: [{ description: { text: f.fix } }] } : {}),
          properties: { severity: f.severity, status: f.status },
        })),
      },
    ],
  };
}

export function saveSarif(repo: string, commit: string, findings: Finding[]): string {
  const dir = join(repo, ".factory/results");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${commit}-verify.sarif.json`);
  writeFileSync(path, `${JSON.stringify(toSarif(commit, findings), null, 2)}\n`);
  return path;
}

export function verdictFindings(repo: string, commit: string, reply: string): { findings: Finding[]; counts: Record<Severity, number> } {
  const findings = parseFindings(reply);
  saveSarif(repo, commit, findings);
  return { findings, counts: countFindings(findings) };
}
