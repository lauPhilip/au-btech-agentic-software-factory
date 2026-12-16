// Replay, part 2: runs an agent on each picked change (src/replay/pick.ts). A detached worktree at the commit before the merge gets the issue
// as its only prompt. Questions the zone gate would put to a person are denied, as no one watches. Then the pull request's own test files are
// copied in and run one by one with the related command from factory/wizard.yaml. The run is saved as .factory/replay/<time>-<agent>.json.
// The Wizard runs one replay at a time on replay.run (count, agent) and logs replay.finished; replay.list returns the saved runs.
import { exec, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { changeLines, replayPrompt, score, type Attempt, type Change } from "../../src/replay/pick.ts";
import { ghApi, type Gh } from "../../src/events/followup.ts";
import { pickChanges } from "../../src/replay/pick.ts";
import { pickAgent } from "./agents.ts";
import { readConfig } from "./config.ts";
import { judge, pickOption, readGate } from "./gate.ts";
import { AgentRunner, type AgentCommand, type Decide } from "./runner.ts";
import { spawnConnect, type Connect } from "./worktree.ts";
import type { Hub } from "./hub.ts";
import type { Log } from "./log.ts";

interface ReplayDeps {
  connect: Connect;
  related: string;
  gh?: Gh;
  quietMs?: number;
}

export interface ReplayRun {
  at: string;
  agent: string;
  model?: string;
  changes: (ReturnType<typeof score> & { pr: number; issue: number; error?: string })[];
  solved: number;
}

const run = promisify(exec);
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

function denyQuestions(repo: string, worktree: string): Decide {
  const { map, tools } = readGate(repo);
  return async (request) => {
    const verdict = judge(map, tools, request.toolCall, worktree);
    const optionId = pickOption(request.options, verdict.verdict === "ask" ? "deny" : verdict.verdict);
    return optionId ? { outcome: "selected", optionId } : { outcome: "cancelled" };
  };
}

async function testsPassed(worktree: string, related: string, tests: string[]): Promise<number> {
  let passed = 0;
  for (const file of tests) {
    const ok = await run(related.replaceAll("{files}", JSON.stringify(file)), { cwd: worktree }).then(
      () => true,
      () => false,
    );
    if (ok) passed += 1;
  }
  return passed;
}

async function attempt(repo: string, change: Change, agent: AgentCommand, deps: ReplayDeps): Promise<Attempt> {
  const worktree = join(repo, ".factory/replay/worktrees", `pr-${change.pr}-${Date.now()}`);
  git(repo, "worktree", "add", "--detach", worktree, change.parent);
  const { target, stop } = deps.connect(agent, worktree);
  let seconds = 0;
  let tokens = 0;
  const runner = new AgentRunner(
    worktree,
    (type, data) => {
      const usage = data as { seconds?: number; tokens?: { total?: number } };
      if (type === "agent.usage") [seconds, tokens] = [seconds + Number(usage.seconds ?? 0), tokens + Number(usage.tokens?.total ?? 0)];
    },
    denyQuestions(repo, worktree),
    deps.quietMs,
  );
  try {
    await runner.start(target);
    await runner.prompt(replayPrompt(change, deps.gh));
    await runner.close();
    git(worktree, "add", "-A");
    const lines = changeLines(worktree, "HEAD", "--cached");
    git(worktree, "checkout", change.merge, "--", ...change.tests);
    const passed = await testsPassed(worktree, deps.related, change.tests);
    return { passed, total: change.tests.length, lines, seconds, ...(tokens ? { tokens } : {}) };
  } finally {
    stop?.();
    git(repo, "worktree", "remove", "--force", worktree);
  }
}

async function runReplay(
  repo: string,
  changes: Change[],
  name: string,
  agent: AgentCommand,
  deps: ReplayDeps,
  model?: string,
): Promise<ReplayRun & { file: string }> {
  const results: ReplayRun["changes"] = [];
  for (const change of changes) {
    const result = await attempt(repo, change, agent, deps).then(
      (a) => ({ pr: change.pr, issue: change.issue, ...score(change, a) }),
      (err: Error) => ({
        pr: change.pr,
        issue: change.issue,
        ...score(change, { passed: 0, total: change.tests.length, lines: 0, seconds: 0 }),
        error: err.message,
      }),
    );
    results.push(result);
  }
  const at = new Date().toISOString();
  const replay: ReplayRun = { at, agent: name, ...(model ? { model } : {}), changes: results, solved: results.filter((r) => r.solved).length };
  const dir = join(repo, ".factory/replay");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${at.replace(/[:.]/g, "-")}-${name}.json`);
  writeFileSync(file, `${JSON.stringify(replay, null, 2)}\n`);
  return { ...replay, file };
}

function formatRun(replay: ReplayRun & { file: string }): string {
  const rows = replay.changes.map(
    (c) =>
      `#${c.pr} (issue #${c.issue}): ${c.solved ? "solved" : "not solved"}, tests ${Math.round(c.passRate * 100)}%, size ${c.sizeRatio}x, ${c.minutes} min${c.tokens ? `, ${c.tokens} tokens` : ""}${c.error ? ` (${c.error})` : ""}`,
  );
  return [
    ...rows,
    `${replay.agent}${replay.model ? ` (${replay.model})` : ""} solved ${replay.solved} of ${replay.changes.length}. Saved to ${replay.file}`,
  ].join("\n");
}

export function readRuns(repo: string): ReplayRun[] {
  const dir = join(repo, ".factory/replay");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .reverse()
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as ReplayRun);
}

function quietGh(repo: string): Gh {
  let github: Gh | undefined;
  try {
    github = ghApi(repo);
  } catch {
    github = undefined;
  }
  return (path) => {
    try {
      return github?.(path) ?? {};
    } catch {
      return {};
    }
  };
}

export function registerReplay(hub: Hub, repo: string, log?: Log, connect: Connect = spawnConnect, gh: Gh = quietGh(repo)): void {
  let running = false;
  hub.on("replay.list", (_e, reply) => reply({ type: "replay.runs", data: { runs: readRuns(repo), running } }));
  hub.on("replay.run", (e, reply) => {
    const data = (e.data ?? {}) as { count?: number; agent?: string };
    if (running) return reply({ type: "error", data: "A replay is already running." });
    const config = readConfig(repo);
    const related = config.checks.find((c) => c.related)?.related;
    if (!related) return reply({ type: "error", data: "Replay needs a check with a related command ({files}) in factory/wizard.yaml." });
    const { name, profile } = pickAgent(config.agents, data.agent || undefined);
    const changes = pickChanges(repo, Number(data.count) || 10);
    running = true;
    hub.broadcast({ type: "replay.started", data: { agent: name, changes: changes.map((c) => c.pr) } });
    void runReplay(repo, changes, name, profile, { connect, related, gh, quietMs: config.quietMinutes * 60_000 })
      .then((replay) => {
        log?.("replay", "replay.finished", { agent: replay.agent, changes: replay.changes.length, solved: replay.solved });
        hub.broadcast({ type: "replay.done", data: { text: formatRun(replay), runs: readRuns(repo) } });
      })
      .catch((err: Error) => hub.broadcast({ type: "error", data: `Replay stopped: ${err.message}` }))
      .finally(() => (running = false));
  });
}
