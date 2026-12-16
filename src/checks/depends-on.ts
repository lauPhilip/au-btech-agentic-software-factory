// Depends-on check from specs/merge-order/proposal.md: a pull request may name other pull requests it waits on, one `Depends-On: <url>` line
// each, as in Zuul and Mergify. Factory Wizard writes these lines for linked changes across repos. The check fails while a named pull request
// is open, closed without merging, or can't be read, so a required check makes GitHub refuse the merge until the parts before it are merged.
// It reads the pull request from a URL, or in GitHub Actions from the event, and always fetches the body fresh, so a re-run sees edits.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { Violation } from "./commits.js";

export interface PullState {
  merged: boolean;
  state: string;
  body?: string | null;
}

export type ReadPull = (url: string) => PullState;

const PULL = /^https:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/(\d+)\/?$/;

export function dependsOnUrls(body: string): string[] {
  const urls = [...body.matchAll(/^\s*depends-on:\s*(\S+)\s*$/gim)].map((m) => m[1].replace(/\/$/, ""));
  return [...new Set(urls)];
}

export function checkDependsOn(body: string, read: ReadPull): Violation[] {
  return dependsOnUrls(body).flatMap((url): Violation[] => {
    const fail = (detail: string): Violation[] => [{ sha: url, rule: "depends-on", detail }];
    if (!PULL.test(url)) return fail("is not a GitHub pull request URL, like https://github.com/owner/repo/pull/12");
    let pull: PullState;
    try {
      pull = read(url);
    } catch (err) {
      return fail(`can't be read (${(err as Error).message.split("\n")[0]}); give the job a token that can read that repo`);
    }
    if (pull.merged) return [];
    return fail(pull.state === "closed" ? "was closed without merging; a person decides what happens to this part" : "is not merged yet; merge it first");
  });
}

const ghPull: ReadPull = (url) => {
  const [, owner, repo, number] = PULL.exec(url) ?? [];
  if (!owner) throw new Error(`${url} is not a pull request URL`);
  const out = execFileSync("gh", ["api", `repos/${owner}/${repo}/pulls/${number}`], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return JSON.parse(out) as PullState;
};

export function eventPullUrl(path = process.env.GITHUB_EVENT_PATH): string | undefined {
  if (!path) return undefined;
  const event = JSON.parse(readFileSync(path, "utf8")) as { pull_request?: { html_url?: string } };
  return event.pull_request?.html_url;
}

export function readDependsOn(url: string | undefined, read: ReadPull = ghPull, event = process.env.GITHUB_EVENT_PATH): Violation[] {
  const at = url ?? eventPullUrl(event);
  if (!at) return [{ sha: "depends-on", rule: "depends-on", detail: "name a pull request URL, or run it on a pull_request event in GitHub Actions" }];
  try {
    return checkDependsOn(read(at).body ?? "", read);
  } catch (err) {
    return [{ sha: at, rule: "depends-on", detail: `can't be read (${(err as Error).message.split("\n")[0]})` }];
  }
}
