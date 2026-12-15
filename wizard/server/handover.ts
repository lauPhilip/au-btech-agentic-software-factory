// Verify start for Wizard threads, kept out of sessions.ts so that file stays short. startVerify needs all checks to pass at the latest
// commit. The first time, it fixes the thread's criteria (criteria.ts) and logs them as criteria.set. Then it starts the verifier
// thread with a prompt that lists them, and starts Verify screenshots (screenshots.ts) when the thread changed UI files.
import { isCurrent, type CheckRun } from "./checks.ts";
import type { DeskConfig } from "./config.ts";
import { threadCriteria, type Criteria, type IssueBody } from "./criteria.ts";
import type { Hub } from "./hub.ts";
import type { Log } from "./log.ts";
import { shootLater, withImages, type Capture } from "./screenshots.ts";
import { verifyPrompt } from "./verify.ts";

export interface Thread {
  id: string;
  repo: string;
  base: string;
  prompt: string;
  worktree: string;
  config: DeskConfig;
  checks?: CheckRun;
  criteria?: Criteria;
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
  const prompt = verifyPrompt(s.repo, { base: s.base, commit: run.commit, task: s.prompt, proposals: deps.proposals, criteria: s.criteria });
  const id = await deps.start(prompt);
  deps.log(s.id, "verify.started", { commit: run.commit, verifier: id });
  deps.hub.broadcast({ type: "verify.started", session: s.id, data: { commit: run.commit, verifier: id } });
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
