// Factory setup: the steps that turn a company repo into a factory repo, shared by `factory setup` and the Wizard's setup page.
// branch makes factory-setup from a clean tree; copy runs the real Copier through uvx with the answers, so `copier update` still works later;
// cli adds the factory CLI as a dev dependency, only in a repo with a package.json (other repos use the Wizard's bundled CLI); init and baseline
// are `factory init` and `factory health --baseline`; check runs `factory check all` on the result. Callers can add steps before check, as the
// Wizard does for the first project. Commands go through a Run function, so tests use fakes and the Wizard shows each line as it comes.
// A failed step stops the run; runSetup can start again from that step. undo puts the repo back on the branch it started from.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { initFactory } from "../init.js";
import { health } from "../health/run.js";

const TEMPLATE = "gh:lauPhilip/au-btech-agentic-software-factory";
export const PACKAGE = "github:lauPhilip/au-btech-agentic-software-factory";
const COPIER = ["--from", "copier==9.19.1", "copier"];
export const BRANCH = "factory-setup";

export interface Answers {
  organisation: string;
  owner: string;
  mode: "manual" | "auto";
  ref: string;
  template?: string;
}

interface Output {
  code: number;
  out: string;
}

export type Run = (command: string, args: string[], cwd: string) => Promise<Output>;

export interface Context {
  dir: string;
  answers: Answers;
  run: Run;
  factory: string[];
}

export interface StepResult {
  id: string;
  ok: boolean;
  skipped?: boolean;
  log: string[];
}

export interface Step {
  id: string;
  title: string;
  run: (ctx: Context) => Promise<StepResult>;
}

const lines = (text: string) => text.split(/\r?\n/).filter((l) => l.trim());
const done = (id: string, ok: boolean, log: string[], skipped = false): StepResult => ({ id, ok, log, ...(skipped ? { skipped } : {}) });

export function checkAnswers(a: Answers): string | undefined {
  if (!a.organisation.trim()) return "Give the name of your organisation.";
  if (!/^@[A-Za-z0-9-]+(\/[A-Za-z0-9._-]+)?$/.test(a.owner)) return "The owner is a GitHub handle or team that starts with @, such as @acme-lead.";
  if (a.mode !== "manual" && a.mode !== "auto") return "The starting mode is manual or auto.";
  if (!a.ref.trim()) return "Say which template version to copy.";
  return undefined;
}

export async function folderProblem(dir: string, run: Run): Promise<string | undefined> {
  const git = (...args: string[]) => run("git", args, dir);
  if ((await git("rev-parse", "--is-inside-work-tree")).code !== 0) return "This folder is not a git repo. Pick the top folder of your repo.";
  if ((await git("status", "--porcelain")).out.trim()) return "The repo has unsaved changes. Commit or stash them first.";
  if (existsSync(join(dir, "factory"))) return "This repo already has a factory/ folder. Open it in the Wizard instead.";
  return undefined;
}

async function branch(ctx: Context): Promise<StepResult> {
  const git = (...args: string[]) => ctx.run("git", args, ctx.dir);
  const current = (await git("rev-parse", "--abbrev-ref", "HEAD")).out.trim();
  if (current === BRANCH) return done("branch", true, [`Already on ${BRANCH}.`]);
  const problem = await folderProblem(ctx.dir, ctx.run);
  if (problem) return done("branch", false, [problem]);
  const made = await git("switch", "-c", BRANCH);
  if (made.code !== 0)
    return done("branch", false, [...lines(made.out), `Could not make branch ${BRANCH}. If it is left from an earlier try, delete it first.`]);
  return done("branch", true, [`Made branch ${BRANCH} from ${current}.`]);
}

async function copy(ctx: Context): Promise<StepResult> {
  const { organisation, owner, mode, ref, template = TEMPLATE } = ctx.answers;
  const data = [`organisation=${organisation}`, `owner=${owner}`, `starting_mode=${mode}`].flatMap((d) => ["--data", d]);
  const r = await ctx.run("uvx", [...COPIER, "copy", "--defaults", "--overwrite", "--quiet", "--vcs-ref", ref, ...data, template, "."], ctx.dir);
  if (r.code === 127) return done("copy", false, ["uv is not installed. Install it on the Tools step, then try again."]);
  if (r.code !== 0) return done("copy", false, [...lines(r.out).slice(-8), "Copier could not copy the factory."]);
  return done("copy", true, [`Copied the factory (${ref}) with Copier.`]);
}

async function cli(ctx: Context): Promise<StepResult> {
  if (!existsSync(join(ctx.dir, "package.json"))) return done("cli", true, ["No package.json, so the Wizard's own factory CLI runs the checks."], true);
  const add = await ctx.run("npm", ["install", "--save-dev", "--no-audit", "--no-fund", `${PACKAGE}#${ctx.answers.ref}`], ctx.dir);
  if (add.code !== 0) return done("cli", false, [...lines(add.out).slice(-8), "npm could not add the factory CLI."]);
  const script = await ctx.run("npm", ["pkg", "set", "scripts.factory=factory"], ctx.dir);
  if (script.code !== 0) return done("cli", false, [...lines(script.out), "npm could not add the factory script."]);
  return done("cli", true, ["Added the factory CLI as a dev dependency and the factory script to package.json."]);
}

function init(ctx: Context): Promise<StepResult> {
  const r = initFactory(ctx.dir);
  if (typeof r === "string") return Promise.resolve(done("init", false, [r]));
  return Promise.resolve(done("init", true, [r.length ? `Updated ${r.join(", ")}.` : "Nothing to change."]));
}

function baseline(ctx: Context): Promise<StepResult> {
  if (!existsSync(join(ctx.dir, "factory/health/tools.yaml")))
    return Promise.resolve(done("baseline", true, ["No dead-code tools known for this code yet. Add them to factory/health/tools.yaml later."], true));
  const r = health(ctx.dir, true);
  return Promise.resolve(done("baseline", r.code === 0, [...r.out, ...r.err]));
}

async function check(ctx: Context): Promise<StepResult> {
  const [command, ...args] = ctx.factory;
  const r = await ctx.run(command, [...args, "check", "all", "HEAD..HEAD"], ctx.dir);
  return done("check", r.code === 0, lines(r.out));
}

export function setupSteps(extra: Step[] = []): Step[] {
  return [
    { id: "branch", title: `Make branch ${BRANCH}`, run: branch },
    { id: "copy", title: "Copy the factory with Copier", run: copy },
    { id: "cli", title: "Add the factory CLI", run: cli },
    { id: "init", title: "Fill in owner and zones", run: init },
    { id: "baseline", title: "Save today's dead code as the baseline", run: baseline },
    ...extra,
    { id: "check", title: "Run every check", run: check },
  ];
}

export async function runSetup(ctx: Context, steps: Step[], from = 0, onStep?: (r: StepResult) => void): Promise<StepResult[]> {
  const results: StepResult[] = [];
  for (const step of steps.slice(from)) {
    const r = await step.run(ctx).catch((err: Error) => done(step.id, false, [err.message.split("\n")[0]]));
    results.push(r);
    onStep?.(r);
    if (!r.ok) break;
  }
  return results;
}

export async function undoSetup(dir: string, back: string, run: Run): Promise<string | undefined> {
  const git = (...args: string[]) => run("git", args, dir);
  for (const args of [
    ["checkout", "-f", back],
    ["clean", "-fd"],
    ["branch", "-D", BRANCH],
  ]) {
    const r = await git(...args);
    if (r.code !== 0) return `git ${args[0]} failed: ${lines(r.out)[0] ?? "no output"}`;
  }
  return undefined;
}

export const realRun: Run = (command, args, cwd) =>
  new Promise((resolve) => {
    const shell = process.platform === "win32" && (command === "npm" || command === "npx");
    const child = spawn(shell ? [command, ...args.map((a) => `"${a}"`)].join(" ") : command, shell ? [] : args, { cwd, shell, windowsHide: true });
    let out = "";
    child.stdout?.on("data", (d: Buffer) => (out += d.toString()));
    child.stderr?.on("data", (d: Buffer) => (out += d.toString()));
    child.on("error", (err: NodeJS.ErrnoException) => resolve({ code: err.code === "ENOENT" ? 127 : 1, out: err.message }));
    child.on("close", (code) => resolve({ code: code ?? 1, out }));
  });
