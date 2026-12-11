// Linked changes: work that spans repos is one thread and one pull request per repo, sharing a change name. Each pull request body lists
// the other parts and says to merge them in order, dependency first, only when every part is green. When a part opens its pull request,
// the Wizard comments its link on the parts that already have one, so every pull request links every other.
import { execFile } from "node:child_process";

export interface Part {
  repo: string;
  branch: string;
  url?: string;
}

export type Comment = (url: string, body: string) => Promise<void>;

export const ghComment: Comment = (url, body) =>
  new Promise((done, fail) =>
    execFile("gh", ["pr", "comment", url, "--body", body], { timeout: 30_000, windowsHide: true }, (err, _out, stderr) =>
      err ? fail(new Error(`could not comment on ${url}: ${String(stderr).trim() || err.message}`)) : done(),
    ),
  );

export function changeName(raw: unknown): string | undefined {
  if (raw === undefined || raw === "") return undefined;
  const name = String(raw).trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(name)) throw new Error("a change name uses small letters, digits and dashes, at most 40");
  return name;
}

export function changeSection(change: string, others: Part[]): string {
  const lines = others.map((p) => `- ${p.repo}: ${p.url ?? `branch ${p.branch}, no pull request yet`}`);
  return [
    `## Linked change: ${change}`,
    "",
    "This pull request is one part of a change across repos. Merge the parts in order, dependency first, and only when every part is green.",
    "",
    ...(lines.length > 0 ? lines : ["- No other parts yet."]),
  ].join("\n");
}

export async function tellParts(change: string, repo: string, url: string, others: Part[], comment: Comment = ghComment): Promise<string[]> {
  const told: string[] = [];
  for (const part of others.filter((p) => p.url)) {
    await comment(part.url!, `Linked change ${change}: the part in ${repo} is ${url}. Merge the parts in order, dependency first, when all are green.\n\n_Posted by Factory Wizard._`);
    told.push(part.url!);
  }
  return told;
}
