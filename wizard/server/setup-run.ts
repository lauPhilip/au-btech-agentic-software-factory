// Steps 4 to 6 of the setup page in the main process. setup.run runs the setup steps (src/setup/steps.ts) plus the first project
// (setup-project.ts), sending each step as it starts and ends; from starts again at a failed step. setup.undo puts the repo back on the
// branch it was on. After a good run, ready(dir) lets the setup window sign in with the new factory's own agent settings (step 5), and
// setup.agent sets the project's agent. setup.summary lists the files the setup added and the zones with their owners (step 6).
// setup.commit commits on factory-setup with you as co-author and, with pr, pushes and opens a draft pull request with gh. On a new PC git
// has no name or email: the summary says so and suggests them from your GitHub account (its noreply address), and commit saves the ones
// you give with git config --global first.
// The template is this Wizard's own version tag; FACTORY_WIZARD_TEMPLATE and FACTORY_WIZARD_TEMPLATE_REF point it elsewhere (tests).
import type { Hub } from "./hub.ts";
import { BUNDLED_CLI } from "./checks.ts";
import { readConfig } from "./config.ts";
import { setProjectAgent } from "./projects.ts";
import { checkProject, projectStep, type FirstProject } from "./setup-project.ts";
import { modeOf, readAutonomyFile, type AutonomyZone } from "../../src/autonomy.ts";
import { BRANCH, checkAnswers, runSetup, setupSteps, undoSetup, type Answers, type Run } from "../../src/setup/steps.ts";

export interface RunDeps {
  run: Run;
  version: string;
  ready: (dir: string) => void;
  env?: NodeJS.ProcessEnv;
}

interface RunRequest {
  dir: string;
  answers: Omit<Answers, "ref" | "template">;
  project: FirstProject;
  from?: number;
}

export const PR_BODY =
  "Adds the agentic software factory with Factory Wizard: rules, skills, factory config and the checks workflow.\n\nBefore you merge, check the zones and owners in factory/autonomy.yaml.";

export function answersFor(req: RunRequest, version: string, env: NodeJS.ProcessEnv = process.env): Answers {
  const template = env.FACTORY_WIZARD_TEMPLATE;
  return { ...req.answers, ref: env.FACTORY_WIZARD_TEMPLATE_REF ?? `v${version}`, ...(template ? { template } : {}) };
}

export function summary(dir: string, status: string): { files: string[]; zones: { name: string; mode: string; owner: string; paths: string[] }[] } {
  const files = status
    .split("\n")
    .map((l) => l.slice(3).trim())
    .filter(Boolean);
  const zones = ((readAutonomyFile(dir).zones ?? []) as (AutonomyZone & { owner?: string })[]).map((z) => ({
    name: z.name,
    mode: modeOf(z),
    owner: z.owner ?? "",
    paths: z.paths,
  }));
  return { files, zones };
}

export interface Who {
  name: string;
  email: string;
}

async function gitWho(dir: string, run: Run): Promise<Who> {
  const get = async (key: string) => (await run("git", ["config", key], dir)).out.trim();
  return { name: await get("user.name"), email: await get("user.email") };
}

export async function identity(dir: string, run: Run): Promise<Who & { known: boolean }> {
  const who = await gitWho(dir, run);
  if (who.name && who.email) return { ...who, known: true };
  const gh = await run("gh", ["api", "user", "--jq", '[.login, .id, .name // ""] | @tsv'], dir);
  const [login, id, name] = gh.code === 0 ? gh.out.trim().split("\t") : [];
  const noreply = login && id ? `${id}+${login}@users.noreply.github.com` : "";
  return { name: who.name || name || login || "", email: who.email || noreply, known: false };
}

async function knownWho(dir: string, run: Run, given?: Who): Promise<Who> {
  const who = await gitWho(dir, run);
  if ((who.name && who.email) || !given?.name.trim() || !given.email.includes("@")) return who;
  const saved = { name: who.name || given.name.trim(), email: who.email || given.email.trim() };
  await run("git", ["config", "--global", "user.name", saved.name], dir);
  await run("git", ["config", "--global", "user.email", saved.email], dir);
  return saved;
}

async function commit(dir: string, pr: boolean, run: Run, given?: Who): Promise<string> {
  const git = (...args: string[]) => run("git", args, dir);
  const { name, email } = await knownWho(dir, run, given);
  if (!name || !email) throw new Error("git does not know your name and email. Fill them in above, then commit again.");
  await git("add", "-A");
  const made = await git("commit", "-q", "-m", "(add): factory setup from Factory Wizard", "-m", `Co-authored-by: ${name} <${email}>`);
  if (made.code !== 0 && !/nothing to commit/.test(made.out)) throw new Error(`git commit failed: ${made.out.trim().split("\n").at(-1)}`);
  if (!pr) return `Committed on ${BRANCH}.`;
  const push = await git("push", "-u", "origin", BRANCH);
  if (push.code !== 0) throw new Error(`git push failed: ${push.out.trim().split("\n").at(-1)}`);
  const opened = await run("gh", ["pr", "create", "--draft", "--head", BRANCH, "--title", "(add): factory setup", "--body", PR_BODY], dir);
  if (opened.code !== 0) throw new Error(`gh could not open the pull request: ${opened.out.trim().split("\n").at(-1)}`);
  return opened.out.trim().split("\n").at(-1) ?? "";
}

export function registerSetupRun(hub: Hub, deps: RunDeps): void {
  let back = "";
  let project = "";
  hub.on("setup.run", (e, reply) => {
    const req = e.data as RunRequest;
    const answers = answersFor(req, deps.version, deps.env);
    const wrong = checkAnswers(answers) ?? checkProject(req.project);
    if (wrong) return reply({ type: "error", data: wrong });
    project = req.project.name;
    const steps = setupSteps([projectStep(req.project)]);
    const ctx = { dir: req.dir, answers, run: deps.run, factory: ["node", BUNDLED_CLI] };
    void (async () => {
      if (!req.from) back = (await deps.run("git", ["rev-parse", "--abbrev-ref", "HEAD"], req.dir)).out.trim();
      reply({ type: "setup.plan", data: steps.map(({ id, title }) => ({ id, title })) });
      const results = await runSetup(ctx, steps, req.from ?? 0, (r) => reply({ type: "setup.step", data: r }));
      const ok = results.length === steps.length - (req.from ?? 0) && results.every((r) => r.ok);
      if (ok) deps.ready(req.dir);
      reply({ type: "setup.done", data: ok });
    })();
  });
  hub.on("setup.undo", (e, reply) => {
    const dir = String((e.data as { dir?: string }).dir);
    void undoSetup(dir, back, deps.run).then((problem) => reply(problem ? { type: "error", data: problem } : { type: "setup.undone", data: dir }));
  });
  hub.on("setup.agent", (e, reply) => {
    const { dir, agent } = e.data as { dir: string; agent: string };
    try {
      setProjectAgent(dir, project, agent, Object.keys(readConfig(dir).agents.profiles));
      reply({ type: "setup.agent", data: agent });
    } catch (err) {
      reply({ type: "error", data: (err as Error).message });
    }
  });
  hub.on("setup.summary", (e, reply) => {
    const dir = String((e.data as { dir?: string }).dir);
    void (async () => {
      const s = await deps.run("git", ["status", "--porcelain", "--untracked-files=all"], dir);
      reply({ type: "setup.summary", data: { ...summary(dir, s.out), who: await identity(dir, deps.run) } });
    })();
  });
  hub.on("setup.commit", (e, reply) => {
    const { dir, pr, who } = e.data as { dir: string; pr: boolean; who?: Who };
    commit(dir, pr, deps.run, who).then(
      (done) => reply({ type: "setup.committed", data: done }),
      (err: Error) => reply({ type: "error", data: err.message }),
    );
  });
}
