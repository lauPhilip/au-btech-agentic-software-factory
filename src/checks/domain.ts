// Domain check: each topic in domain/<topic>/ has rules.md with an owner in its front matter and examples.md with one table of
// Case | Input | Expected | Kind, where kind is good, exception or never and every case name is used once. Agents read these files;
// the domain expert who owns the topic writes them. readExamples gives the rows to the Propose and Verify stations.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import type { Violation } from "./commits.js";

const KINDS = ["good", "exception", "never"] as const;
const HEAD = ["case", "input", "expected", "kind"];

export interface Example {
  case: string;
  input: string;
  expected: string;
  kind: string;
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

function readTable(text: string): { head: string[]; rows: string[][] } | undefined {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l, i) => l.trim().startsWith("|") && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] ?? ""));
  if (start < 0) return undefined;
  const rows: string[][] = [];
  for (let i = start + 2; i < lines.length && lines[i].trim().startsWith("|"); i++) rows.push(cells(lines[i]));
  return { head: cells(lines[start]).map((c) => c.toLowerCase()), rows };
}

export function parseExamples(text: string): Example[] {
  const table = readTable(text);
  if (!table) return [];
  return table.rows.map((r) => ({ case: r[0] ?? "", input: r[1] ?? "", expected: r[2] ?? "", kind: (r[3] ?? "").toLowerCase() }));
}

export function checkTopic(topic: string, rules: string | undefined, examples: string | undefined): Violation[] {
  const out: Violation[] = [];
  const add = (file: string, rule: string, detail: string) => out.push({ sha: `domain/${topic}/${file}`, rule, detail });
  if (rules === undefined) add("rules.md", "domain-files", "each topic needs rules.md");
  else {
    const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(rules);
    const meta = front ? (parse(front[1]) as Record<string, unknown> | null) : null;
    if (!meta?.owner) add("rules.md", "domain-owner", "start rules.md with front matter that names the owner (the domain expert)");
  }
  if (examples === undefined) return [...out, { sha: `domain/${topic}/examples.md`, rule: "domain-files", detail: "each topic needs examples.md" }];
  const table = readTable(examples);
  if (!table || HEAD.some((h, i) => table.head[i] !== h)) {
    add("examples.md", "domain-table", "examples.md needs a table with the columns Case | Input | Expected | Kind");
    return out;
  }
  if (table.rows.length === 0) add("examples.md", "domain-table", "the table has no examples");
  const seen = new Set<string>();
  table.rows.forEach((row, i) => {
    const name = row[0] || `row ${i + 1}`;
    if (row.length < 4 || row.slice(0, 4).some((c) => !c)) add("examples.md", "domain-row", `${name}: fill in every column`);
    if (row[3] && !KINDS.includes(row[3].toLowerCase() as never)) add("examples.md", "domain-kind", `${name}: kind is one of ${KINDS.join(", ")}`);
    if (seen.has(row[0])) add("examples.md", "domain-row", `${name} is used twice`);
    seen.add(row[0]);
  });
  return out;
}

export function readDomain(dir = "domain"): { topic: string; rules?: string; examples?: string }[] {
  if (!existsSync(dir)) return [];
  const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : undefined);
  return readdirSync(dir)
    .filter((name) => statSync(join(dir, name)).isDirectory())
    .map((topic) => ({ topic, rules: read(join(dir, topic, "rules.md")), examples: read(join(dir, topic, "examples.md")) }));
}

export function readDomainCheck(dir = "domain"): Violation[] {
  return readDomain(dir).flatMap((t) => checkTopic(t.topic, t.rules, t.examples));
}
