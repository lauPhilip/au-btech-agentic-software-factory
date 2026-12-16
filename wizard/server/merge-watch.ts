// Merge watch for linked changes (specs/merge-order/proposal.md): while the Wizard is open it asks GitHub, every two minutes, whether a part
// that another part waits on (`after`) has merged. When one has, it re-runs the depends-on workflow on each waiting part's pull request, so
// that check turns green without a push, and comments there to say why. Only parts with an open thread and a pull request are watched.
import type { Gh } from "./classify.ts";
import type { Comment } from "./changes.ts";

export interface Watched {
  name: string;
  change?: string;
  url?: string;
  after?: string[];
}

const PULL = /^https:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/(\d+)$/;
export const WORKFLOW = "Depends-on";
export const EVERY = Number(process.env.FACTORY_WIZARD_MERGE_WATCH_MS) || 120_000;

const waitsOn = (part: Watched, on: Watched) => part.change === on.change && !!part.url && (part.after ?? []).includes(on.name.toLowerCase());

export class MergeWatch {
  private readonly merged = new Set<string>();

  constructor(
    private readonly gh: Gh,
    private readonly comment: Comment,
  ) {}

  async tick(parts: Watched[]): Promise<string[]> {
    const reran: string[] = [];
    const watched = parts.filter((p) => p.url && !this.merged.has(p.url) && parts.some((o) => waitsOn(o, p)));
    for (const part of watched) {
      if (!(await this.isMerged(part.url!))) continue;
      this.merged.add(part.url!);
      for (const next of parts.filter((o) => waitsOn(o, part) && !this.merged.has(o.url!))) {
        const ran = await this.rerun(next.url!);
        const what = ran ? "re-ran the depends-on check" : "found no depends-on run to re-run; push or edit the body to run it";
        await this.comment(next.url!, `${part.name} merged (${part.url}), so Factory Wizard ${what}.\n\n_Posted by Factory Wizard._`);
        reran.push(next.url!);
      }
    }
    return reran;
  }

  private async isMerged(url: string): Promise<boolean> {
    const [, owner, repo, n] = PULL.exec(url) ?? [];
    if (!owner) return false;
    return (await this.gh(["api", `repos/${owner}/${repo}/pulls/${n}`, "--jq", ".merged"]).catch(() => "false")).trim() === "true";
  }

  private async rerun(url: string): Promise<boolean> {
    const [, owner, repo, n] = PULL.exec(url)!;
    const sha = (await this.gh(["api", `repos/${owner}/${repo}/pulls/${n}`, "--jq", ".head.sha"])).trim();
    const runs = await this.gh([
      "api",
      `repos/${owner}/${repo}/actions/runs?event=pull_request&head_sha=${sha}`,
      "--jq",
      `[.workflow_runs[] | select(.name == "${WORKFLOW}") | .id][0]`,
    ]);
    const id = runs.trim();
    if (!/^\d+$/.test(id)) return false;
    await this.gh(["api", "-X", "POST", `repos/${owner}/${repo}/actions/runs/${id}/rerun`]);
    return true;
  }
}
