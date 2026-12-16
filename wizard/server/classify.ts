// Classify station in the Wizard: the lead reads open issues that have no verdict yet and judges each one; the Wizard does the writing.
// It adds only labels from the fixed list in factory/wizard.yaml (classify), posts the lead's question when more info is needed, and
// logs issue.classified with the verdict, labels, zones and reason. grill() hands one issue to the Grill station (grill.ts). Uses the person's own `gh` sign-in in each checkout.
// Each listed issue carries its "Done when" criteria and "Depends on" issues from the issue forms; with require_done_when (the default),
// an issue without criteria cannot be ready, so the lead asks for them with needs-info (SFF-RFC-0003, agent-readable issues).
// In a project with several repos it lists issues from every linked repo, each with that repo's own labels, and the lead names the repo for a verdict.
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import type { Log } from "./log.ts";
import { grillIssue } from "./grill.ts";

const VERDICTS = ["ready", "needs-info", "out-of-scope"] as const;
type Verdict = (typeof VERDICTS)[number];

export interface ClassifyConfig {
  labels: string[];
  verdicts: Record<Verdict, string>;
  require_done_when: boolean;
}

export const DEFAULT_CLASSIFY: ClassifyConfig = {
  labels: ["bug", "feature", "docs", "chore", "size:small", "size:medium", "size:large"],
  verdicts: { ready: "factory", "needs-info": "needs-info", "out-of-scope": "out-of-scope" },
  require_done_when: true,
};

export type Gh = (args: string[]) => Promise<string>;

export function ghIn(repo: string): Gh {
  return (args) =>
    new Promise((done, fail) => {
      execFile("gh", args, { cwd: repo, timeout: 30_000, windowsHide: true, maxBuffer: 4_000_000 }, (err, stdout, stderr) =>
        err ? fail(new Error(`gh ${args[0]} ${args[1] ?? ""} failed: ${(stderr || err.message).trim()}`)) : done(stdout),
      );
    });
}

export function readClassify(raw: unknown): ClassifyConfig {
  const c = (raw ?? {}) as { labels?: unknown; verdicts?: Partial<Record<Verdict, unknown>>; require_done_when?: unknown };
  const labels = Array.isArray(c.labels) ? c.labels.map(String) : DEFAULT_CLASSIFY.labels;
  const verdicts = { ...DEFAULT_CLASSIFY.verdicts };
  for (const v of VERDICTS) if (typeof c.verdicts?.[v] === "string") verdicts[v] = String(c.verdicts[v]);
  return { labels, verdicts, require_done_when: c.require_done_when !== false };
}

function section(body: string, name: RegExp): string {
  const lines = body.split(/\r?\n/);
  const start = lines.findIndex((l) => /^#{2,4}\s/.test(l) && name.test(l));
  if (start < 0) return "";
  const end = lines.findIndex((l, i) => i > start && /^#{1,4}\s/.test(l));
  return lines
    .slice(start + 1, end < 0 ? undefined : end)
    .join("\n")
    .trim();
}

export function doneWhen(body: string): string[] {
  return section(body, /done when|acceptance criteria/i)
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*]|\d+[.)])\s*(?:\[[ x]\]\s*)?/i, "").trim())
    .filter((l) => l && l !== "_No response_");
}

function dependsOn(body: string): number[] {
  return [...section(body, /depends on/i).matchAll(/#(\d+)/g)].map((m) => Number(m[1]));
}

export function loadClassify(repo: string): ClassifyConfig {
  const path = join(repo, "factory/wizard.yaml");
  return readClassify(existsSync(path) ? (parse(readFileSync(path, "utf8")) ?? {}).classify : undefined);
}

interface Issue {
  number: number;
  title: string;
  body: string;
  labels: { name: string }[];
}

const BODY = 2000;

export class Classifier {
  constructor(
    private readonly gh: Gh,
    private readonly config: ClassifyConfig,
    private readonly log: Log,
    private readonly session = "classify",
  ) {}

  private readonly criteria = new Map<number, number>();

  async newIssues(): Promise<string> {
    const raw = await this.gh(["issue", "list", "--state", "open", "--limit", "30", "--json", "number,title,body,labels"]);
    const done = new Set(Object.values(this.config.verdicts));
    const fresh = (JSON.parse(raw) as Issue[])
      .filter((i) => !i.labels.some((l) => done.has(l.name)))
      .map((i) => ({
        number: i.number,
        title: i.title,
        labels: i.labels.map((l) => l.name),
        done_when: doneWhen(i.body),
        depends_on: dependsOn(i.body),
        body: i.body.length > BODY ? `${i.body.slice(0, BODY)}…` : i.body,
      }));
    for (const i of fresh) this.criteria.set(i.number, i.done_when.length);
    return JSON.stringify({ issues: fresh, verdicts: VERDICTS, labels: this.config.labels });
  }

  async classify(args: Record<string, unknown>): Promise<string> {
    const issue = Number(args.issue);
    const verdict = String(args.verdict) as Verdict;
    const reason = String(args.reason ?? "").trim();
    const labels = Array.isArray(args.labels) ? args.labels.map(String) : [];
    const zones = Array.isArray(args.zones) ? args.zones.map(String) : [];
    if (!Number.isInteger(issue) || issue <= 0) throw new Error("classify_issue needs the issue number");
    if (!VERDICTS.includes(verdict)) throw new Error(`verdict is one of ${VERDICTS.join(", ")}`);
    if (!reason) throw new Error("classify_issue needs a reason");
    const unknown = labels.filter((l) => !this.config.labels.includes(l));
    if (unknown.length > 0) throw new Error(`labels not in factory/wizard.yaml classify.labels: ${unknown.join(", ")}`);
    if (verdict === "ready" && this.config.require_done_when && this.criteria.get(issue) === 0) {
      throw new Error(`issue #${issue} has no "Done when" criteria, so it cannot be ready; use needs-info and ask for them`);
    }
    const added = [...labels, this.config.verdicts[verdict]];
    for (const label of added) await this.gh(["label", "create", label]).catch(() => undefined);
    await this.gh(["issue", "edit", String(issue), "--add-label", added.join(",")]);
    if (verdict !== "ready")
      await this.gh([
        "issue",
        "comment",
        String(issue),
        "--body",
        `${verdict === "needs-info" ? "Needs more info" : "Out of scope"}: ${reason}\n\n_Classified by the lead agent in Factory Wizard._`,
      ]);
    this.log(this.session, "issue.classified", { issue, verdict, labels: added, zones, reason }, { actor: "agent" });
    return `issue #${issue}: ${verdict}, labels ${added.join(", ")}`;
  }

  grill(args: Record<string, unknown>): Promise<string> {
    return grillIssue(this.gh, this.log, args, this.session);
  }
}

export interface Station {
  newIssues(): Promise<string>;
  classify(args: Record<string, unknown>): Promise<string>;
  grill(args: Record<string, unknown>): Promise<string>;
}

export class RepoClassifiers implements Station {
  constructor(
    private readonly repos: () => { github: string; path?: string; state: string }[],
    private readonly make: (path: string, github: string) => Station,
  ) {}

  private readonly made = new Map<string, Station>();

  private station(path: string, github: string): Station {
    if (!this.made.has(path)) this.made.set(path, this.make(path, github));
    return this.made.get(path)!;
  }

  private linked() {
    return this.repos().filter((r) => r.state === "linked" && r.path);
  }

  async newIssues(): Promise<string> {
    const linked = this.linked();
    if (linked.length === 1) return this.station(linked[0].path!, linked[0].github).newIssues();
    const lists = await Promise.all(linked.map(async (r) => ({ repo: r.github, ...JSON.parse(await this.station(r.path!, r.github).newIssues()) })));
    return JSON.stringify({ repos: lists, note: "Name the repo in classify_issue." });
  }

  private pick(tool: string, args: Record<string, unknown>): Station {
    const linked = this.linked();
    const name = typeof args.repo === "string" ? args.repo.toLowerCase() : undefined;
    const repo = linked.length === 1 && !name ? linked[0] : linked.find((r) => r.github.toLowerCase() === name);
    if (!repo) throw new Error(`${tool} needs repo, one of ${linked.map((r) => r.github).join(", ")}`);
    return this.station(repo.path!, repo.github);
  }

  async classify(args: Record<string, unknown>): Promise<string> {
    return this.pick("classify_issue", args).classify(args);
  }

  async grill(args: Record<string, unknown>): Promise<string> {
    return this.pick("grill_issue", args).grill(args);
  }
}
