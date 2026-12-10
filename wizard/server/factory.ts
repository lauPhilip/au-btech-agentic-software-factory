// Factory views for the Wizard: the autonomy map, the connector modules with their tool classes, the proposals a session changed, and recording a person's decision on a proposal.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { parse } from "yaml";
import { loadConnector, type Connector } from "../../src/checks/connectors.ts";

export interface FactoryView {
  autonomy: unknown;
  connectors: (Connector & { added: boolean })[];
}

export interface Proposal {
  path: string;
  status: string;
  text: string;
}

const STATUS_LINE = /^- \*\*Status:\*\* .*$/m;
const PROPOSAL = /^specs\/[^/]+\/proposal\.md$/;

export function readFactory(repo: string): FactoryView {
  const autonomyPath = join(repo, "factory/autonomy.yaml");
  const autonomy = existsSync(autonomyPath) ? parse(readFileSync(autonomyPath, "utf8")) : null;
  const root = join(repo, "integrations");
  const permissionsPath = join(repo, "factory/permissions.json");
  const added = existsSync(permissionsPath) ? Object.keys(JSON.parse(readFileSync(permissionsPath, "utf8"))) : [];
  const connectors = existsSync(root)
    ? readdirSync(root, { withFileTypes: true })
        .filter((d) => d.isDirectory() && existsSync(join(root, d.name, "connector.yaml")))
        .map((d) => loadConnector(d.name, root))
        .map((c) => ({ ...c, added: added.includes(c.name) }))
    : [];
  return { autonomy, connectors };
}

export function proposalStatus(text: string): string {
  return STATUS_LINE.exec(text)?.[0].replace("- **Status:** ", "").trim() ?? "unknown";
}

export function readProposals(worktree: string, paths: string[]): Proposal[] {
  return paths
    .filter((p) => PROPOSAL.test(p) && existsSync(join(worktree, p)))
    .map((path) => {
      const text = readFileSync(join(worktree, path), "utf8");
      return { path, status: proposalStatus(text), text };
    });
}

export function decideProposal(worktree: string, path: string, status: "approved" | "rejected"): Proposal {
  const file = join(worktree, path);
  if (!PROPOSAL.test(path) || relative(worktree, file).startsWith(`..${sep}`)) throw new Error(`${path} is not a proposal`);
  const text = readFileSync(file, "utf8");
  if (!STATUS_LINE.test(text)) throw new Error(`${path} has no "- **Status:**" line`);
  const next = text.replace(STATUS_LINE, `- **Status:** ${status}`);
  writeFileSync(file, next);
  return { path, status, text: next };
}
