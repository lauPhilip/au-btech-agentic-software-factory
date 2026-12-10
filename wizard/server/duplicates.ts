// Duplicate check for Wizard threads: before a thread starts on an issue or opens a pull request for it, look for an open thread or an open
// pull request that already works on the same issue, so work is reused instead of done twice. Pull requests come from `gh api`; when gh is
// missing or fails, only local threads are checked. A proposal for the issue already on the main checkout is passed on as a hint, not a stop.
import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface OpenPr {
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  head: { ref: string };
}

export interface OpenThread {
  id: string;
  branch: string;
  prompt: string;
}

export type ListPrs = () => Promise<OpenPr[]>;

export function issueOf(text: string): number | undefined {
  const m = /(?:^|[^\w&/])#(\d+)\b/.exec(text);
  return m ? Number(m[1]) : undefined;
}

export function mentions(text: string | null, issue: number): boolean {
  return new RegExp(`(?:^|[^\\w&/])#${issue}\\b`).test(text ?? "");
}

export function ghPrs(repo: string): ListPrs {
  return () =>
    new Promise((done) => {
      execFile("gh", ["api", "repos/{owner}/{repo}/pulls?state=open&per_page=100"], { cwd: repo, timeout: 15_000, windowsHide: true }, (err, stdout) => {
        if (err) return done([]);
        try {
          done(JSON.parse(stdout) as OpenPr[]);
        } catch {
          done([]);
        }
      });
    });
}

export function proposalsFor(repo: string, issue: number): string[] {
  const specs = join(repo, "specs");
  if (!existsSync(specs)) return [];
  return readdirSync(specs)
    .map((dir) => `specs/${dir}/proposal.md`)
    .filter((path) => existsSync(join(repo, path)) && mentions(readFileSync(join(repo, path), "utf8"), issue));
}

export async function findDuplicate(
  text: string,
  threads: OpenThread[],
  prs: ListPrs,
  self?: { id: string; branch: string },
): Promise<{ issue: number; reason: string; url?: string } | undefined> {
  const issue = issueOf(text);
  if (issue === undefined) return undefined;
  const thread = threads.find((t) => t.id !== self?.id && mentions(t.prompt, issue));
  if (thread) return { issue, reason: `thread "${thread.prompt.split("\n")[0]}" already works on #${issue} (branch ${thread.branch}); message that thread instead` };
  const pr = (await prs()).find((p) => p.head.ref !== self?.branch && (mentions(p.title, issue) || mentions(p.body, issue)));
  if (pr) return { issue, url: pr.html_url, reason: `pull request #${pr.number} already works on #${issue} (${pr.html_url}); continue on its branch ${pr.head.ref} instead` };
  return undefined;
}
