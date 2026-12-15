// Issue poller for triggers (ADR-0006): while the Wizard is open it asks GitHub every 2 minutes for the open issues changed most recently.
// It sends the last ETag, so an unchanged list comes back as 304 Not Modified, which does not count against the rate limit. Pull requests are
// left out. It returns only issues changed since its last look, kept in .factory/wizard/triggers.json, so on start it catches up on what came
// in while the Wizard was closed. On the very first look it only notes the time: old issues are never picked up in a flood.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export interface PolledIssue {
  number: number;
  title: string;
  body: string;
  author: string;
  association: string;
  labels: string[];
  created: string;
  updated: string;
}

export interface Seen {
  etag?: string;
  updated?: string;
}

export type GhRaw = (args: string[]) => Promise<string>;

export const POLL_MINUTES = 2;
const PAGE = 30;
const PAGES = 3;
const LIST = `repos/{owner}/{repo}/issues?state=open&sort=updated&direction=desc&per_page=${PAGE}`;

interface RawIssue {
  number: number;
  title: string;
  body: string | null;
  user: { login: string } | null;
  author_association: string;
  labels: ({ name: string } | string)[];
  created_at: string;
  updated_at: string;
  pull_request?: unknown;
}

export function splitResponse(raw: string): { status: number; etag?: string; body: string } {
  const text = raw.replace(/\r\n/g, "\n");
  const cut = text.indexOf("\n\n");
  const head = cut < 0 ? text : text.slice(0, cut);
  const status = Number(/^HTTP\/[\d.]+ (\d{3})/.exec(head)?.[1] ?? 0);
  const etag = /^etag:\s*(.+)$/im.exec(head)?.[1].trim();
  return { status, ...(etag ? { etag } : {}), body: cut < 0 ? "" : text.slice(cut + 2) };
}

const toIssue = (i: RawIssue): PolledIssue => ({
  number: i.number,
  title: i.title,
  body: i.body ?? "",
  author: i.user?.login ?? "",
  association: i.author_association,
  labels: i.labels.map((l) => (typeof l === "string" ? l : l.name)),
  created: i.created_at,
  updated: i.updated_at,
});

export class IssuePoller {
  constructor(
    private readonly gh: GhRaw,
    private readonly file: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  static fileFor(repo: string): string {
    return join(repo, ".factory/wizard/triggers.json");
  }

  seen(): Seen {
    return existsSync(this.file) ? (JSON.parse(readFileSync(this.file, "utf8")) as Seen) : {};
  }

  private save(seen: Seen): void {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, `${JSON.stringify(seen, null, 2)}\n`);
  }

  private async page(n: number, etag?: string): Promise<{ status: number; etag?: string; issues: RawIssue[] }> {
    const args = ["api", "-i", `${LIST}&page=${n}`, ...(etag ? ["-H", `If-None-Match: ${etag}`] : [])];
    const res = await this.gh(args).catch((err: Error) => {
      if (/\b304\b/.test(err.message)) return "HTTP/1.1 304 Not Modified\n\n";
      throw err;
    });
    const { status, etag: next, body } = splitResponse(res);
    return { status, etag: next, issues: status === 200 && body.trim() ? (JSON.parse(body) as RawIssue[]) : [] };
  }

  async look(): Promise<PolledIssue[]> {
    const seen = this.seen();
    if (!seen.updated) {
      this.save({ updated: this.now().toISOString() });
      return [];
    }
    const first = await this.page(1, seen.etag);
    if (first.status === 304) return [];
    if (first.status !== 200) throw new Error(`GitHub answered ${first.status || "nothing"} for the issue list`);
    const changed = (list: RawIssue[]) => list.filter((i) => i.updated_at > seen.updated!);
    const all = changed(first.issues);
    for (let n = 2, last = first.issues; n <= PAGES && last.length === PAGE && changed(last).length === PAGE; n++) {
      last = (await this.page(n)).issues;
      all.push(...changed(last));
    }
    const issues = all.filter((i) => !i.pull_request).map(toIssue);
    const newest = first.issues.reduce((max, i) => (i.updated_at > max ? i.updated_at : max), seen.updated);
    this.save({ ...(first.etag ? { etag: first.etag } : {}), updated: newest });
    return issues;
  }
}
