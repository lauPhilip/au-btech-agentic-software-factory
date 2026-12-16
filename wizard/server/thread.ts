// One Wizard thread and what a person or Verify does with it: review its files, decide a proposal, open its draft pull request,
// and record a Verify verdict on the thread it checks. sessions.ts keeps the threads and calls these with a ThreadCtx.
import type * as acp from "@agentclientprotocol/sdk";
import type { AgentRunner } from "./runner.ts";
import type { Hub } from "./hub.ts";
import { readGate } from "./gate.ts";
import { changes, openDraftPr } from "./review.ts";
import { isCurrent, type CheckRun } from "./checks.ts";
import type { DeskConfig } from "./config.ts";
import { acceptance, parseVerdict, type VerdictRecord } from "./verify.ts";
import { countFindings, heldBy, parseFindings, saveSarif } from "./findings.ts";
import { decideProposal, readProposals } from "./factory.ts";
import type { Log } from "./log.ts";
import type { ThreadState } from "./states.ts";
import { linkParts, tellParts, type Comment } from "./changes.ts";
import { prText } from "./handover.ts";
import type { Criteria } from "./criteria.ts";
import { afterPr, proofGate, proofSummary, proveVerdict, type ProofRecord, type Verifying } from "./proofrecord.ts";
import type { Guard } from "./budget.ts";

export interface Session {
  id: string;
  repo: string;
  name: string;
  change?: string;
  after?: string[];
  url?: string;
  config: DeskConfig;
  branch: string;
  worktree: string;
  base: string;
  prompt: string;
  state: ThreadState;
  transcript: string;
  turn: string;
  reply: string;
  runner: AgentRunner;
  guard: Guard;
  checks?: CheckRun;
  tries: number;
  verifies?: string;
  verdict?: VerdictRecord;
  criteria?: Criteria;
  verifying?: Verifying;
  proof?: ProofRecord;
  stop?: () => void;
  pending: Map<string, (outcome: acp.RequestPermissionOutcome) => void>;
}

export type Where = { repo?: string; name?: string; change?: string; after?: string[] };

export function fresh(repo: string, where: Where, verifies?: Session) {
  const own = verifies ? {} : { change: where.change, after: where.after };
  return {
    name: verifies?.name ?? where.name ?? repo,
    ...own,
    state: "queued" as ThreadState,
    transcript: "",
    turn: "",
    reply: "",
    tries: 0,
    verifies: verifies?.id,
  };
}

export interface ThreadCtx {
  repo: string;
  log: Log;
  hub: Hub;
  comment: Comment;
  track: (s: Session, type: string) => void;
  check: (id: string) => Promise<CheckRun>;
  unique: (text: string, verb: string, self?: Session) => Promise<void>;
  all: () => Session[];
}

const report = (hub: Hub, session: string) => (err: Error) => hub.broadcast({ type: "error", session, data: err.message });

export function reviewThread(s: Session, hub: Hub) {
  const files = changes(s.worktree, s.base, readGate(s.repo).map);
  if (s.checks && !s.checks.stale && !isCurrent(s.checks, s.worktree)) {
    s.checks = { ...s.checks, stale: true };
    hub.broadcast({ type: "checks", session: s.id, data: s.checks });
  }
  return {
    base: s.base,
    files,
    proposals: readProposals(
      s.worktree,
      files.map((f) => f.path),
    ),
  };
}

export async function decideThread(s: Session, ctx: ThreadCtx, path: string, status: string, note: string): Promise<void> {
  if (status !== "approved" && status !== "rejected") throw new Error("a proposal is approved or rejected");
  const proposal = decideProposal(s.worktree, path, status);
  ctx.log(s.id, "proposal.decision", { path, status, note, by: "human" });
  ctx.log(s.id, "acceptance", acceptance("proposal", s.worktree, status, s.checks, s.verdict, { path, note }));
  ctx.hub.broadcast({ type: "proposal.decided", session: s.id, data: { path, status: proposal.status, note } });
  ctx.track(s, "session.prompt");
  const next = status === "approved" ? "Continue with the spec, plan and tasks next to it (station 3)." : "Revise the proposal or stop.";
  await s.guard.prompt(`A person ${status} the proposal in ${path}.${note ? ` Their note: ${note}` : ""} ${next}`);
}

export async function openThreadPr(s: Session, ctx: ThreadCtx, reason?: string): Promise<string> {
  const checks = s.checks?.ok && s.checks.scope === "full" && isCurrent(s.checks, s.worktree) ? s.checks : await ctx.check(s.id);
  if (!checks.clean) throw new Error("the worktree has uncommitted changes; commit them before opening a pull request");
  if (!checks.ok) throw new Error("checks fail; fix them before opening a pull request");
  const held = heldBy(s.repo, s.verdict, checks.commit);
  if (held) throw new Error(held);
  proofGate(s, checks.commit, reason, ctx.log);
  await ctx.unique(s.prompt, "No new pull request", s);
  const { title, body } = prText(s, checks, reason);
  const { parts, section } = linkParts(s, ctx.all());
  const url = (s.url = await openDraftPr(s.worktree, s.branch, title, section ? `${body}\n\n${section}` : body));
  await afterPr(s, checks.commit, url).catch(report(ctx.hub, s.id));
  if (s.change) await tellParts(s.change, s.name, url, parts, ctx.comment).catch(report(ctx.hub, s.id));
  ctx.log(s.id, "pr.opened", { url });
  ctx.log(s.id, "acceptance", acceptance("change", s.worktree, "draft PR", checks, s.verdict, { url, proof: proofSummary(s.proof, checks.commit) }));
  ctx.hub.broadcast({ type: "pr.opened", session: s.id, data: { url } });
  ctx.track(s, "pr.opened");
  return url;
}

export function recordVerdict(verifier: Session, author: Session | undefined, ctx: ThreadCtx): void {
  const verdict = parseVerdict(verifier.reply);
  if (!verdict || !verifier.verifies) return;
  const findings = parseFindings(verifier.reply);
  saveSarif(ctx.repo, verifier.base, findings);
  const data = { commit: verifier.base, verdict, verifier: verifier.id, findings, counts: countFindings(findings) };
  if (author) author.verdict = data;
  if (author) void proveVerdict(author, verifier, data, { log: ctx.log, hub: ctx.hub }).catch(report(ctx.hub, author.id));
  ctx.log(verifier.verifies, "verify.verdict", data);
  ctx.hub.broadcast({ type: "verify.verdict", session: verifier.verifies, data });
}
