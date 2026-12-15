// Criteria for proof (specs/proof): each thread gets a numbered list, C1, C2 and so on, that Verify must prove one by one.
// They come from the issue's "Done when" (in the prompt, or fetched with gh for the issue the prompt names), the "Done when" of proposals
// in the change, and the domain examples that apply. With none of these, the prompt's first line is C1. Bug issues are marked, since a
// bug fix needs a red then green test. handover.ts fixes the list the first time Verify starts, so a later edit to the issue does not move the goal.
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { doneWhen } from "./classify.ts";
import { matchingExamples, type TopicExamples } from "./domain.ts";
import { issueOf } from "./duplicates.ts";

export type Source = "issue" | "proposal" | "example" | "prompt";
export interface Criterion {
  id: string;
  text: string;
  source: Source;
}
export interface Criteria {
  list: Criterion[];
  issue?: number;
  bug: boolean;
}
export type IssueBody = (repo: string, issue: number) => Promise<{ body: string; labels: string[] }>;

export const ghIssue: IssueBody = (repo, issue) =>
  new Promise((done) => {
    execFile("gh", ["api", `repos/{owner}/{repo}/issues/${issue}`], { cwd: repo, timeout: 15_000, windowsHide: true }, (err, stdout) => {
      if (err) return done({ body: "", labels: [] });
      try {
        const data = JSON.parse(stdout) as { body?: string; labels?: { name: string }[] };
        done({ body: data.body ?? "", labels: (data.labels ?? []).map((l) => l.name) });
      } catch {
        done({ body: "", labels: [] });
      }
    });
  });

export function doneList(body: string): string[] {
  const heading = doneWhen(body);
  if (heading.length > 0) return heading;
  const lines = body.split(/\r?\n/);
  const start = lines.findIndex((l) => /^\s*\**(done when|acceptance criteria)\**:?\**\s*$/i.test(l));
  if (start < 0) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l, i) => !/^\s*([-*]|\d+[.)])\s+/.test(l) && (l.trim() !== "" || i > 0));
  return doneWhen(`## Done when\n${rest.slice(0, end < 0 ? undefined : end).join("\n")}`);
}

export function proposalCriteria(worktree: string, paths: string[]): string[] {
  return paths.filter((p) => existsSync(join(worktree, p))).flatMap((p) => doneList(readFileSync(join(worktree, p), "utf8")));
}

export function exampleCriteria(topics: TopicExamples[]): string[] {
  return topics.flatMap((t) => t.examples.map((e) => `Example ${t.topic}/${e.case} (${e.kind}): ${e.input} -> ${e.expected}`));
}

export function buildCriteria(parts: Partial<Record<Exclude<Source, "prompt">, string[]>>, prompt: string): Criterion[] {
  const seen = new Set<string>();
  const items = (["issue", "proposal", "example"] as const).flatMap((source) => (parts[source] ?? []).map((text) => ({ source, text: text.trim() })));
  const unique = items.filter((i) => i.text && !seen.has(i.text.toLowerCase()) && seen.add(i.text.toLowerCase()));
  const list = unique.length > 0 ? unique : [{ source: "prompt" as const, text: prompt.split("\n")[0].trim() }];
  return list.map((c, i) => ({ id: `C${i + 1}`, ...c }));
}

export async function threadCriteria(repo: string, worktree: string, prompt: string, proposals: string[], fetch: IssueBody = ghIssue): Promise<Criteria> {
  const issue = issueOf(prompt);
  const fetched = issue === undefined ? { body: "", labels: [] } : await fetch(repo, issue);
  const inPrompt = doneList(prompt);
  const bug = fetched.labels.some((l) => /^(type: )?bug$/i.test(l)) || /^\s*(\(fix\)|fix\b|bug\b)/i.test(prompt);
  const parts = {
    issue: inPrompt.length > 0 ? inPrompt : doneList(fetched.body),
    proposal: proposalCriteria(worktree, proposals),
    example: exampleCriteria(matchingExamples(repo, [prompt, ...proposals].join("\n"))),
  };
  return { list: buildCriteria(parts, prompt), issue, bug };
}

export function criteriaText(criteria: Criteria): string {
  return [
    "Criteria to prove. Give each one its own proof line, from what you ran yourself:",
    ...criteria.list.map((c) => `${c.id}: ${c.text} [${c.source}]`),
    ...(criteria.bug ? ["This is a bug fix: one of the proofs must be a test that fails without the fix."] : []),
    "Proof: <C1> test <test file> | run <command you ran> | shot <image file> | gap <why there is no proof>",
  ].join("\n");
}
