// Delivery runner: deploys one commit to one environment from factory/delivery.yaml. Runs before, deploy and smoke in order, and rolls
// back to the last good commit when smoke fails, at once if the zones allow it, otherwise only if a person says yes. Plain module with
// no Electron code, so the Wizard, `factory deliver` and a company's own scheduler share it. Each step goes in the event log.
// Each command gets only the secrets its environment names, minted fresh for that step when the secret has a mint command.
// Every deploy and rollback also leaves a deploy record in .factory/deploys/ (record.ts).
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fill, loadDelivery, mayRollBack, readState, saveState, type Environment } from "./config.js";
import { resolveSecrets } from "../credentials.js";
import { writeDeployRecord } from "./record.js";

interface Step {
  name: "before" | "deploy" | "smoke" | "rollback";
  command: string;
  ok: boolean;
  output: string;
}

export interface DeliverResult {
  env: string;
  sha: string;
  previous?: string;
  ok: boolean;
  rolledBack: boolean;
  steps: Step[];
  reason?: string;
}

export type Exec = (command: string, cwd: string, timeoutMs: number, env?: Record<string, string>) => Promise<{ ok: boolean; output: string }>;
type Ask = (question: string) => Promise<boolean>;
type Log = (type: string, data: unknown, actor: "human" | "gate" | "wizard") => void;

export interface DeliverOptions {
  repo?: string;
  env: string;
  sha?: string;
  by: string;
  exec?: Exec;
  ask?: Ask;
  log?: Log;
  vault?: NodeJS.ProcessEnv;
}

const KEEP = 20_000;

const runShell: Exec = (command, cwd, timeoutMs, env) =>
  new Promise((done) => {
    const child = spawn(command, { cwd, shell: true, timeout: timeoutMs, windowsHide: true, env: { ...process.env, ...env } });
    let output = "";
    const add = (chunk: Buffer) => (output = (output + chunk.toString()).slice(-KEEP));
    child.stdout.on("data", add);
    child.stderr.on("data", add);
    child.on("error", (err) => done({ ok: false, output: `${output}${err.message}` }));
    child.on("close", (code, signal) => done({ ok: code === 0, output: signal ? `${output}\nstopped after ${timeoutMs / 60_000} minutes` : output }));
  });

function fileLog(repo: string, env: string, by: string): Log {
  const dir = join(repo, ".factory/wizard");
  return (type, data, actor) => {
    mkdirSync(dir, { recursive: true });
    const line = { schema: 1, at: new Date().toISOString(), session: `deliver-${env}`, type, actor, source: "deliver", on_behalf_of: by, data };
    appendFileSync(join(dir, `deliver-${env}.jsonl`), `${JSON.stringify(line)}\n`);
  };
}

function git(repo: string, ...args: string[]): string {
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

function resolveCommit(repo: string, branch: string, sha: string | undefined): string {
  let full: string;
  try {
    full = git(repo, "rev-parse", "--verify", `${sha ?? branch}^{commit}`);
  } catch {
    throw new Error(`no commit ${sha ?? branch} in this repo`);
  }
  try {
    git(repo, "merge-base", "--is-ancestor", full, branch);
  } catch {
    throw new Error(`commit ${full.slice(0, 7)} is not on ${branch}; only merged work is deployed`);
  }
  return full;
}

function secretsFor(env: Environment, repo: string, vault: NodeJS.ProcessEnv = process.env): () => Record<string, string> {
  return () => resolveSecrets(env.secrets, env.mint, vault, repo).env;
}

function findEnv(environments: Environment[], name: string): Environment {
  const env = environments.find((e) => e.name === name);
  if (!env) throw new Error(`no environment "${name}" in factory/delivery.yaml (have: ${environments.map((e) => e.name).join(", ")})`);
  return env;
}

export async function deliver(o: DeliverOptions): Promise<DeliverResult> {
  const repo = o.repo ?? ".";
  const exec = o.exec ?? runShell;
  const log = o.log ?? fileLog(repo, o.env, o.by);
  const started = new Date();
  const config = loadDelivery(repo);
  const env = findEnv(config.environments, o.env);
  const sha = resolveCommit(repo, config.branch, o.sha);
  const previous = readState(repo)[env.name]?.current;
  const values = { sha, previous, env: env.name };
  const limit = env.timeout_minutes * 60_000;
  const steps: Step[] = [];
  const secrets = secretsFor(env, repo, o.vault);
  const run = async (name: Step["name"], template: string) => {
    const command = fill(template, values);
    let extra: Record<string, string>;
    try {
      extra = secrets();
    } catch (err) {
      steps.push({ name, command, ok: false, output: (err as Error).message });
      return false;
    }
    const step = { name, command, ...(await exec(command, repo, limit, extra)) };
    steps.push(step);
    return step.ok;
  };
  const finish = (r: Omit<DeliverResult, "env" | "sha" | "previous" | "steps">): DeliverResult => {
    const result = { env: env.name, sha, ...(previous ? { previous } : {}), steps, ...r };
    log(
      "deploy.finished",
      {
        env: env.name,
        commit: sha,
        ok: r.ok,
        rolled_back: r.rolledBack,
        steps: steps.map((s) => ({ name: s.name, ok: s.ok })),
        ...(r.reason ? { reason: r.reason } : {}),
      },
      "wizard",
    );
    writeDeployRecord(repo, result, o.by, started, "deploy");
    return result;
  };

  log("deploy.started", { env: env.name, commit: sha, previous: previous ?? null }, "human");
  for (const command of env.before) {
    if (!(await run("before", command))) return finish({ ok: false, rolledBack: false, reason: "a before command failed, nothing was deployed" });
  }
  if (!(await run("deploy", env.deploy))) return finish({ ok: false, rolledBack: false, reason: "the deploy command failed" });
  if (await run("smoke", env.smoke)) {
    saveState(repo, env.name, sha, previous);
    return finish({ ok: true, rolledBack: false });
  }
  const may = mayRollBack(repo, env, previous, sha);
  const yes =
    may.auto ||
    (previous !== undefined && (await (o.ask ?? (() => Promise.resolve(false)))(`Smoke check failed on ${env.name}. Roll back to ${previous.slice(0, 7)}?`)));
  if (!yes) return finish({ ok: false, rolledBack: false, reason: `smoke check failed and nothing was rolled back (${may.reason})` });
  const back = await run("rollback", env.rollback);
  log(
    "deploy.rolled_back",
    { env: env.name, commit: sha, to: previous, ok: back, reason: may.auto ? may.reason : "a person said yes" },
    may.auto ? "gate" : "human",
  );
  return finish({
    ok: false,
    rolledBack: back,
    reason: back ? `smoke check failed, rolled back to ${previous.slice(0, 7)}` : "smoke check failed and the rollback failed too",
  });
}

export async function rollBack(o: Omit<DeliverOptions, "sha" | "ask">): Promise<DeliverResult> {
  const repo = o.repo ?? ".";
  const started = new Date();
  const exec = o.exec ?? runShell;
  const log = o.log ?? fileLog(repo, o.env, o.by);
  const env = findEnv(loadDelivery(repo).environments, o.env);
  const { current, previous } = readState(repo)[env.name] ?? {};
  if (!current || !previous) throw new Error(`no earlier good deploy of ${env.name} is recorded, so there is nothing to roll back to`);
  const command = fill(env.rollback, { sha: current, previous, env: env.name });
  const step: Step = { name: "rollback", command, ...(await exec(command, repo, env.timeout_minutes * 60_000, secretsFor(env, repo, o.vault)())) };
  log("deploy.rolled_back", { env: env.name, commit: current, to: previous, ok: step.ok, reason: "a person asked" }, "human");
  if (step.ok) saveState(repo, env.name, previous);
  const result = {
    env: env.name,
    sha: current,
    previous,
    ok: step.ok,
    rolledBack: step.ok,
    steps: [step],
    ...(step.ok ? { reason: `rolled back to ${previous.slice(0, 7)}` } : {}),
  };
  writeDeployRecord(repo, result, o.by, started, "rollback");
  return result;
}
