// Verify start and the draft PR's title and body (with the Proof section) for Wizard threads, kept out of sessions.ts so that file stays short. startVerify needs all checks to pass at the latest
// commit. The first time, it fixes the thread's criteria (criteria.ts) and logs them as criteria.set. Then it starts the verifier
// thread with a prompt that lists them, runs the change's tests on the base commit (redgreen.ts), and starts Verify screenshots
// (screenshots.ts) when the thread changed UI files. The red then green result is kept on the thread as a promise for the proof checker,
// and the verifier's commands are collected (RunLog) until its verdict. With screenshots set up, the verifier's storyboards can be played. Opt-in mutation testing (mutation.ts) runs in the background too. A second start for the same commit returns the running verifier.
import { isCurrent, type CheckRun } from "./checks.ts";
import type { DeskConfig } from "./config.ts";
import { threadCriteria, type Criteria, type IssueBody } from "./criteria.ts";
import type { Hub } from "./hub.ts";
import type { Log } from "./log.ts";
import { shootLater, withImages, type Capture } from "./screenshots.ts";
import { verifyPrompt } from "./verify.ts";
import { closesLine } from "./review.ts";
import { proofSection, type ProofRecord } from "./proofrecord.ts";
import { redGreen, saveRedGreen, type RedGreen } from "./redgreen.ts";
import { RunLog } from "./proof.ts";
import { runMutation, type MutationResult } from "./mutation.ts";
import { testStep } from "./redgreen.ts";
import { playStory, type StoryRecord } from "./storyboard.ts";
import { existsSync } from "node:fs";
import { join, relative } from "node:path";
import type { Verifying } from "./proofrecord.ts";
import type * as acp from "@agentclientprotocol/sdk";

export interface Thread {
  id: string;
  repo: string;
  base: string;
  prompt: string;
  worktree: string;
  config: DeskConfig;
  checks?: CheckRun;
  criteria?: Criteria;
  redgreen?: Promise<RedGreen>;
  verifying?: Verifying;
  proof?: ProofRecord;
  mutation?: Promise<MutationResult>;
}

export function prText(s: Thread, checks: CheckRun, override?: string): { title: string; body: string } {
  const passed = checks.results.map((r) => `- ✓ ${r.name}`).join("\n");
  const body = `${closesLine(s.prompt)}Opened from Factory Wizard as a draft. A person reviews and merges.\n\n## Prompt\n\n${s.prompt}\n\n## Checks\n\nAll checks passed in Factory Wizard at commit ${checks.commit}.\n\n${passed}\n\n${proofSection(s.proof, checks.commit, override)}`;
  return { title: s.prompt.split("\n")[0].slice(0, 72), body };
}

export interface VerifyDeps {
  start: (prompt: string) => Promise<string>;
  log: Log;
  hub: Hub;
  proposals: string[];
  capture?: Capture;
  issue?: IssueBody;
}

export async function startVerify(s: Thread, deps: VerifyDeps): Promise<string> {
  const run = s.checks;
  if (!run?.ok || run.scope !== "full" || !isCurrent(run, s.worktree)) throw new Error("run all checks at the latest commit before verifying");
  if (!s.criteria) {
    s.criteria = await threadCriteria(s.repo, s.worktree, s.prompt, deps.proposals, deps.issue);
    deps.log(s.id, "criteria.set", s.criteria);
    deps.hub.broadcast({ type: "criteria.set", session: s.id, data: s.criteria });
  }
  if (s.verifying?.commit === run.commit && !s.verifying.done) return s.verifying.id;
  const prompt = verifyPrompt(s.repo, { base: s.base, commit: run.commit, task: s.prompt, proposals: deps.proposals, criteria: s.criteria });
  const watch = watchRuns(deps.hub);
  const id = await deps.start(prompt).catch((err: Error) => (watch.stop(), Promise.reject(err)));
  s.verifying = { commit: run.commit, id, runs: watch.runs(id), stop: watch.stop, story: storyPlayer(s, deps.capture) };
  deps.log(s.id, "verify.started", { commit: run.commit, verifier: id });
  deps.hub.broadcast({ type: "verify.started", session: s.id, data: { commit: run.commit, verifier: id } });
  s.redgreen = checkRedGreen(s, run.commit, deps);
  s.mutation = s.config.mutation && checkMutation(s, run.commit, deps);
  const { capture } = deps;
  const shots = s.config.screenshots;
  if (capture && shots) {
    const job = { repo: s.repo, worktrees: s.config.worktrees, config: shots, base: s.base, commit: run.commit, worktree: s.worktree, thread: s.id, capture };
    shootLater(
      job,
      (data) => (deps.log(s.id, "verify.screenshots", data), deps.hub.broadcast({ type: "verify.screenshots", session: s.id, data: withImages(data) })),
    );
  }
  return id;
}

function checkRedGreen(s: Thread, commit: string, deps: VerifyDeps): Promise<RedGreen> {
  const job = { repo: s.repo, worktrees: s.config.worktrees, worktree: s.worktree, base: s.base, commit, checks: s.config.checks };
  const failed = (err: Error): RedGreen => ({ commit, base: s.base, tests: [], skipped: [], error: err.message });
  return redGreen(job)
    .catch(failed)
    .then((result) => {
      if (result.tests.length > 0) saveRedGreen(s.repo, result);
      deps.log(s.id, "redgreen", result);
      deps.hub.broadcast({ type: "redgreen", session: s.id, data: result });
      return result;
    });
}

function watchRuns(hub: Hub): { runs: (id: string) => RunLog; stop: () => void } {
  const logs = new Map<string, RunLog>();
  const runs = (id: string) => logs.get(id) ?? logs.set(id, new RunLog()).get(id)!;
  const client = hub.attach((e) => (e.type === "agent.update" && e.session ? runs(e.session).add(e.data as acp.SessionUpdate) : undefined));
  return { runs, stop: () => client.detach() };
}

function storyPlayer(s: Thread, capture: Capture | undefined): Verifying["story"] {
  const play = capture?.play;
  const config = s.config.screenshots;
  if (!play || !config) return undefined;
  const folder = join(s.repo, ".factory/wizard/evidence", s.id);
  return (ref: string, tree: string): Promise<StoryRecord | undefined> => {
    const file = join(tree, ref);
    if (relative(tree, file).startsWith("..") || !existsSync(file)) return Promise.resolve(undefined);
    return playStory({ file, cwd: tree, config, folder, play });
  };
}

function checkMutation(s: Thread, commit: string, deps: VerifyDeps): Promise<MutationResult> {
  const job = {
    repo: s.repo,
    worktrees: s.config.worktrees,
    worktree: s.worktree,
    base: s.base,
    commit,
    config: s.config.mutation!,
    tests: testStep(s.config.checks)?.tests,
  };
  return runMutation(job)
    .catch((err: Error): MutationResult => ({ commit, files: [], low: [], error: err.message }))
    .then((result) => (deps.log(s.id, "mutation", result), deps.hub.broadcast({ type: "mutation", session: s.id, data: result }), result));
}
