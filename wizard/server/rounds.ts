// Review loop for triggered pull requests (ADR-0006): after the draft PR opens, a reviewer agent (Verify, in a fresh session) reviews it.
// Its findings go on the PR as a comment. If any is major or a blocker, the author thread gets them to fix; then checks run, the branch is
// pushed and the reviewer looks again. That is one round. The loop ends clean when no major or blocker finding is left. It stops early when
// a round changed nothing or a finding comes back after a fix, and after review_rounds rounds. A stop adds the needs-human label, posts a
// summary and leaves the PR for a person. A person always merges. Each round's findings are logged (review.findings) so `factory lessons` finds repeats.
import type { Log } from "./log.ts";

export interface ReviewFinding {
  id: string;
  severity: string;
  file: string;
  line?: number;
  message: string;
}

export interface Verdict {
  verdict: string;
  commit: string;
  findings: ReviewFinding[];
}

export interface RoundDeps {
  review(session: string): Promise<unknown>;
  fix(session: string, text: string): Promise<unknown>;
  check(session: string): Promise<{ ok: boolean }>;
  push(session: string): Promise<unknown>;
  comment(session: string, body: string): Promise<unknown>;
  label(session: string, name: string): Promise<unknown>;
  log: Log;
}

interface Loop {
  max: number;
  round: number;
  seen: Set<string>;
  commit?: string;
  fixing: boolean;
}

const SERIOUS = ["major", "blocker"];
const where = (f: ReviewFinding) => `${f.file}${f.line ? `:${f.line}` : ""}`;
const list = (findings: ReviewFinding[]) => findings.map((f) => `- ${f.severity} ${where(f)}: ${f.message}`).join("\n");

export function fixPrompt(round: number, findings: ReviewFinding[]): string {
  return [
    `Review round ${round} found these problems in your pull request. Fix each one and commit, in small commits.`,
    "",
    list(findings),
    "",
    "If you think a finding is wrong, say why in your last message instead of changing the code.",
  ].join("\n");
}

export class ReviewLoop {
  private readonly loops = new Map<string, Loop>();

  constructor(private readonly deps: RoundDeps) {}

  busy(): boolean {
    return this.loops.size > 0;
  }

  has(session: string): boolean {
    return this.loops.has(session);
  }

  fixing(session: string): boolean {
    return this.loops.get(session)?.fixing === true;
  }

  start(session: string, max: number): void {
    this.loops.set(session, { max, round: 1, seen: new Set(), fixing: false });
    this.deps.log(session, "review.round", { round: 1 });
    void this.deps.review(session).catch((err: Error) => this.stop(session, `the reviewer did not start: ${err.message}`));
  }

  async onVerdict(session: string, v: Verdict): Promise<void> {
    const loop = this.loops.get(session);
    if (!loop || loop.fixing) return;
    const serious = v.findings.filter((f) => SERIOUS.includes(f.severity));
    if (v.findings.length)
      this.deps.log(session, "review.findings", {
        round: loop.round,
        findings: v.findings.map(({ severity, file, message }) => ({ severity, file, message })),
      });
    const head = `**Review round ${loop.round}** (${v.verdict}, commit ${v.commit.slice(0, 7)})`;
    await this.deps.comment(session, v.findings.length ? `${head}\n\n${list(v.findings)}` : `${head}\n\nNo findings.`);
    if (serious.length === 0) return this.end(session, `clean after ${loop.round} round(s)`, false);
    const back = serious.find((f) => loop.seen.has(f.id));
    if (back) return this.stop(session, `a finding came back after a fix: ${where(back)} ${back.message}`);
    if (loop.commit === v.commit) return this.stop(session, "the last round changed nothing");
    if (loop.round >= loop.max) return this.stop(session, `${loop.max} review rounds and still ${serious.length} major or blocker finding(s)`);
    for (const f of serious) loop.seen.add(f.id);
    loop.commit = v.commit;
    loop.fixing = true;
    await this.deps.fix(session, fixPrompt(loop.round, serious));
  }

  async onIdle(session: string): Promise<void> {
    const loop = this.loops.get(session);
    if (!loop?.fixing) return;
    loop.fixing = false;
    const checks = await this.deps.check(session);
    if (!checks.ok) return this.stop(session, `checks fail after the fixes in round ${loop.round}`);
    await this.deps.push(session);
    loop.round += 1;
    this.deps.log(session, "review.round", { round: loop.round });
    await this.deps.review(session);
  }

  private async stop(session: string, reason: string): Promise<void> {
    await this.deps.label(session, "needs-human").catch(() => undefined);
    return this.end(session, reason, true);
  }

  private async end(session: string, reason: string, human: boolean): Promise<void> {
    const loop = this.loops.get(session);
    this.loops.delete(session);
    const next = human ? "A person needs to look at this pull request. The factory stopped here." : "Ready for a person to review and merge.";
    await this.deps.comment(session, `Review loop ${human ? "stopped" : "done"}: ${reason}. ${next}\n\n_Factory Wizard review loop._`).catch(() => undefined);
    this.deps.log(session, "review.done", { rounds: loop?.round ?? 0, human, reason });
  }
}
