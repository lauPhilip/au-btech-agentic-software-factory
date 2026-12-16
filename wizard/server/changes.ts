// Linked changes: work that spans repos is one thread and one pull request per repo, sharing a change name. Each pull request body lists
// the other parts and says to merge them in order, dependency first, only when every part is green. When a part opens its pull request,
// the Wizard comments its link on the parts that already have one, so every pull request links every other. A part may wait on others (`after`):
// its body then carries one `Depends-On: <url>` line per part it waits on, as in Zuul and Mergify, which the depends-on check reads. Such a part
// opens its pull request only after those parts have one, and an order that loops is refused when the thread starts.
import { execFile } from "node:child_process";

export interface Part {
  repo: string;
  branch: string;
  url?: string;
  after?: string[];
}

export type Linked = { id: string; name: string; branch: string; change?: string; url?: string; after?: string[] };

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

export function afterRepos(raw: unknown, change: string | undefined, repo: string, others: Part[]): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.some((r) => typeof r !== "string")) throw new Error("after is a list of repos, like owner/name");
  const after = [...new Set(raw.map((r: string) => r.trim().toLowerCase()).filter(Boolean))];
  if (after.length === 0) return undefined;
  if (!change) throw new Error("after needs a change name: the parts it waits on share it");
  const me = repo.toLowerCase();
  if (after.includes(me)) throw new Error(`${repo} can't wait on itself`);
  const graph = new Map(others.map((p) => [p.repo.toLowerCase(), p.after ?? []]));
  graph.set(me, after);
  const seen = new Set<string>();
  const loops = (at: string): boolean => (graph.get(at) ?? []).some((next) => next === me || (!seen.has(next) && (seen.add(next), loops(next))));
  if (loops(me)) throw new Error(`that order makes a loop back to ${repo}; parts must wait in one direction`);
  return after;
}

export function dependsOn(after: string[] | undefined, parts: Part[]): string[] {
  return (after ?? []).map((repo) => {
    const part = parts.find((p) => p.repo.toLowerCase() === repo);
    if (!part) throw new Error(`this part waits on ${repo}, which has no thread in the change yet`);
    if (!part.url) throw new Error(`open the pull request in ${repo} first; this part waits on it`);
    return part.url;
  });
}

export function changeSection(change: string, others: Part[], needs: string[] = []): string {
  const lines = others.map((p) => `- ${p.repo}: ${p.url ?? `branch ${p.branch}, no pull request yet`}`);
  const order = [
    "",
    "Merge order: this part waits on the pull requests below. The depends-on check stays red until they are merged.",
    "",
    ...needs.map((u) => `Depends-On: ${u}`),
  ];
  return [
    `## Linked change: ${change}`,
    "",
    "This pull request is one part of a change across repos. Merge the parts in order, dependency first, and only when every part is green.",
    "",
    ...(lines.length > 0 ? lines : ["- No other parts yet."]),
    ...(needs.length > 0 ? order : []),
  ].join("\n");
}

export function linkParts(me: Linked, all: Linked[]): { parts: Part[]; section?: string } {
  if (!me.change) return { parts: [] };
  const parts = all.filter((o) => o.change === me.change && o.id !== me.id).map((o) => ({ repo: o.name, branch: o.branch, url: o.url, after: o.after }));
  return { parts, section: changeSection(me.change, parts, dependsOn(me.after, parts)) };
}

export async function tellParts(change: string, repo: string, url: string, others: Part[], comment: Comment = ghComment): Promise<string[]> {
  const told: string[] = [];
  for (const part of others.filter((p) => p.url)) {
    await comment(
      part.url!,
      `Linked change ${change}: the part in ${repo} is ${url}. Merge the parts in order, dependency first, when all are green.\n\n_Posted by Factory Wizard._`,
    );
    told.push(part.url!);
  }
  return told;
}
