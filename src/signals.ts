// Production signals to issues: asks the signals connector (integrations/signals) for firing alerts over MCP, and opens one GitHub issue per
// alert fingerprint, labelled `signal`, for the Classify station. A fingerprint with an open issue is skipped. When the alert names an
// environment from factory/delivery.yaml, the issue says which commit was deployed there last. Issues are made with the GitHub CLI.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { Connector } from "./checks/connectors.js";

export interface Signal {
  fingerprint: string;
  name: string;
  severity: string;
  summary: string;
  startsAt: string;
  labels: Record<string, string>;
}

export interface Issue {
  title: string;
  body: string;
  labels: string[];
}

export interface Deploy {
  current: string;
  at: string;
}

export interface SignalsGh {
  openBodies: () => string[];
  create: (issue: Issue) => string;
}

const NETWORK = ["HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE"];
const pick = (names: string[]) => Object.fromEntries(names.filter((n) => process.env[n]).map((n) => [n, process.env[n] as string]));

export const marker = (fingerprint: string) => `<!-- signal:${fingerprint} -->`;

export async function listSignals(connector: Connector, cwd = ".", timeoutMs = 60_000): Promise<Signal[]> {
  const transport = new StdioClientTransport({
    command: connector.run.command,
    args: connector.run.args,
    cwd,
    env: { ...getDefaultEnvironment(), ...pick(NETWORK), ...pick(connector.secrets) },
    stderr: "pipe",
  });
  const client = new Client({ name: "factory-signals", version: "0.1.0" });
  try {
    await client.connect(transport, { timeout: timeoutMs });
    const result = (await client.callTool({ name: "signals_list_alerts", arguments: {} }, undefined, { timeout: timeoutMs })) as { isError?: boolean; content: { type: string; text?: string }[] };
    const text = result.content.find((c) => c.type === "text")?.text ?? "[]";
    if (result.isError) throw new Error(text);
    return JSON.parse(text) as Signal[];
  } finally {
    await client.close();
  }
}

export function readDeploys(repo = "."): Record<string, Deploy> {
  const path = join(repo, ".factory/delivery/state.json");
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Record<string, Deploy>) : {};
}

export function issueFor(signal: Signal, deploys: Record<string, Deploy>): Issue {
  const env = signal.labels.environment ?? signal.labels.env;
  const deploy = env ? deploys[env] : undefined;
  const labels = Object.entries(signal.labels).map(([k, v]) => `${k}=${v}`).join(", ");
  const body = [
    `A production alert is firing. Classify it: a bug to fix, noise to tune, or a rollback.`,
    "",
    `- **Alert:** ${signal.name}`,
    `- **Severity:** ${signal.severity}`,
    `- **Since:** ${signal.startsAt}`,
    ...(signal.summary ? [`- **Summary:** ${signal.summary}`] : []),
    ...(labels ? [`- **Labels:** ${labels}`] : []),
    ...(deploy ? [`- **Last deploy to ${env}:** ${deploy.current.slice(0, 7)} at ${deploy.at}`] : env ? [`- **Last deploy to ${env}:** none recorded`] : []),
    "",
    marker(signal.fingerprint),
  ].join("\n");
  return { title: `Signal: ${signal.name} (${signal.severity})`, body, labels: ["signal"] };
}

export function pullSignals(signals: Signal[], deploys: Record<string, Deploy>, gh: SignalsGh): { opened: string[]; skipped: string[] } {
  const open = gh.openBodies().join("\n");
  const opened: string[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (const s of signals) {
    if (seen.has(s.fingerprint) || open.includes(marker(s.fingerprint))) {
      skipped.push(s.fingerprint);
      continue;
    }
    seen.add(s.fingerprint);
    opened.push(gh.create(issueFor(s, deploys)));
  }
  return { opened, skipped };
}

export function cliGh(repo = "."): SignalsGh {
  const api = (args: string[]) => execFileSync("gh", ["api", ...args], { cwd: repo, encoding: "utf8" });
  return {
    openBodies: () => (JSON.parse(api(["repos/{owner}/{repo}/issues?labels=signal&state=open&per_page=100"])) as { body: string | null }[]).map((i) => i.body ?? ""),
    create: (issue) => JSON.parse(api(["repos/{owner}/{repo}/issues", "-f", `title=${issue.title}`, "-f", `body=${issue.body}`, "-f", "labels[]=signal"])).html_url as string,
  };
}
