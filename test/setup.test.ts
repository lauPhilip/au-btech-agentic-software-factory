// Unit tests for the setup steps (src/setup/steps.ts) and the `factory setup` flags (src/setup/cli.ts). git runs for real in a temp repo;
// uvx and npm are fakes that record their calls, so these tests need no network. The real Copier run is in test/feature/copier.feature.test.ts.
// The Wizard's tool list for setup (uv, Install with winget, npx cache Repair) and the setup page's handlers (setup-flow.ts) are tested here too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { BRANCH, checkAnswers, PACKAGE, realRun, runSetup, setupSteps, undoSetup, type Answers, type Context, type Run } from "../src/setup/steps.ts";
import { ownVersion, readAnswers } from "../src/setup/cli.ts";
import { addInstallDirs, installCommand, npxCache, registerInstall } from "../wizard/server/tool-install.ts";
import { checkTools, ghSignedIn, SETUP_TOOLS, signInItem } from "../wizard/server/setup.ts";
import { Hub, type DeskEvent } from "../wizard/server/hub.ts";
import { npxBroken } from "../wizard/ui/tools.ts";
import { cloneTarget, registerSetupFlow, type Folder } from "../wizard/server/setup-flow.ts";
import { checkProject, hostHints, projectName, projectStep } from "../wizard/server/setup-project.ts";
import { answersProblem, questions } from "../wizard/ui/setup-form.ts";
import type { AgentStatusView } from "../wizard/ui/types.ts";

const ANSWERS: Answers = { organisation: "Acme Corp", owner: "@acme-lead", mode: "manual", ref: "v9.9.9" };

function repo(files: Record<string, string> = { "README.md": "# Shop\n" }): string {
  const dir = mkdtempSync(join(tmpdir(), "factory-setup-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
  execFileSync("git", ["add", "."], { cwd: dir });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "init", "--allow-empty"], { cwd: dir });
  return dir;
}

function fake(answers: Record<string, number> = {}): { run: Run; calls: string[] } {
  const calls: string[] = [];
  const run: Run = (command, args, cwd) => {
    if (command === "git") return realRun(command, args, cwd);
    calls.push([command, ...args].join(" "));
    return Promise.resolve({ code: answers[command] ?? 0, out: `${command} said hello\n` });
  };
  return { run, calls };
}

const ctx = (dir: string, run: Run): Context => ({ dir, answers: ANSWERS, run, factory: ["factory"] });
const step = (id: string) => setupSteps().find((s) => s.id === id)!;
const branchOf = (dir: string) => execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: dir, encoding: "utf8" }).trim();

test("checkAnswers wants an organisation, an @ owner, a known mode and a version", () => {
  assert.equal(checkAnswers(ANSWERS), undefined);
  assert.equal(checkAnswers({ ...ANSWERS, owner: "@acme/platform" }), undefined);
  assert.match(checkAnswers({ ...ANSWERS, organisation: " " })!, /organisation/);
  assert.match(checkAnswers({ ...ANSWERS, owner: "acme" })!, /starts with @/);
  assert.match(checkAnswers({ ...ANSWERS, mode: "fast" as "auto" })!, /manual or auto/);
  assert.match(checkAnswers({ ...ANSWERS, ref: "" })!, /version/);
});

test("the branch step makes factory-setup from a clean repo, and is fine to run again", async () => {
  const dir = repo();
  const { run } = fake();
  const first = await step("branch").run(ctx(dir, run));
  assert.ok(first.ok, first.log.join());
  assert.equal(branchOf(dir), BRANCH);
  assert.deepEqual((await step("branch").run(ctx(dir, run))).log, [`Already on ${BRANCH}.`]);
});

test("the branch step stops on a folder that is not a repo, unsaved changes, or a factory already there", async () => {
  const { run } = fake();
  const bare = mkdtempSync(join(tmpdir(), "factory-setup-bare-"));
  assert.match((await step("branch").run(ctx(bare, run))).log[0], /not a git repo/);
  const dirty = repo();
  writeFileSync(join(dirty, "new.txt"), "x");
  assert.match((await step("branch").run(ctx(dirty, run))).log[0], /unsaved changes/);
  const done = repo({ "factory/x.yaml": "a: 1\n" });
  assert.match((await step("branch").run(ctx(done, run))).log[0], /already has a factory/);
  assert.equal(branchOf(done), "main");
});

test("the copy step runs Copier through uvx with the answers and no prompts, and says when uv is missing", async () => {
  const dir = repo();
  const { run, calls } = fake();
  assert.ok((await step("copy").run(ctx(dir, run))).ok);
  assert.equal(
    calls[0],
    "uvx --from copier==9.19.1 copier copy --defaults --overwrite --quiet --vcs-ref v9.9.9 --data organisation=Acme Corp --data owner=@acme-lead --data starting_mode=manual gh:lauPhilip/au-btech-agentic-software-factory .",
  );
  const missing = await step("copy").run(ctx(dir, fake({ uvx: 127 }).run));
  assert.deepEqual([missing.ok, missing.log[0]], [false, "uv is not installed. Install it on the Tools step, then try again."]);
});

test("the cli step adds the factory CLI only to a repo with a package.json", async () => {
  const plain = fake();
  const skipped = await step("cli").run(ctx(repo(), plain.run));
  assert.deepEqual([skipped.ok, skipped.skipped, plain.calls.length], [true, true, 0]);
  const node = fake();
  assert.ok((await step("cli").run(ctx(repo({ "package.json": "{}" }), node.run))).ok);
  assert.deepEqual(node.calls, [`npm install --save-dev --no-audit --no-fund ${PACKAGE}#v9.9.9`, "npm pkg set scripts.factory=factory"]);
  const failed = await step("cli").run(ctx(repo({ "package.json": "{}" }), fake({ npm: 1 }).run));
  assert.deepEqual(failed.log, ["npm said hello", "npm could not add the factory CLI."]);
});

test("runSetup stops at the first failed step and can start again from it; undo puts the repo back", async () => {
  const dir = repo();
  const seen: string[] = [];
  const results = await runSetup(ctx(dir, fake({ uvx: 1 }).run), setupSteps(), 0, (r) => seen.push(`${r.id}:${r.ok}`));
  assert.deepEqual(seen, ["branch:true", "copy:false"]);
  assert.equal(results.length, 2);
  writeFileSync(join(dir, "AGENTS.md"), "# Agents\n");
  const again = await runSetup(ctx(dir, fake({ uvx: 1 }).run), setupSteps(), 1);
  assert.deepEqual(
    again.map((r) => r.id),
    ["copy"],
  );
  assert.equal(await undoSetup(dir, "main", realRun), undefined);
  assert.equal(branchOf(dir), "main");
  assert.ok(!existsSync(join(dir, "AGENTS.md")));
  assert.equal(execFileSync("git", ["branch", "--list", BRANCH], { cwd: dir, encoding: "utf8" }), "");
});

test("factory setup flags default to manual and the tag of the CLI's own version", () => {
  const version = JSON.parse(readFileSync(join(import.meta.dirname, "../package.json"), "utf8")).version;
  assert.equal(ownVersion(), version);
  assert.deepEqual(readAnswers(["setup", "--organisation", "Acme", "--owner", "@a"], "1.2.3"), {
    organisation: "Acme",
    owner: "@a",
    mode: "manual",
    ref: "v1.2.3",
  });
  assert.deepEqual(readAnswers(["setup", "--mode", "auto", "--ref", "HEAD", "--template", "/t"], "1.2.3"), {
    organisation: "",
    owner: "",
    mode: "auto",
    ref: "HEAD",
    template: "/t",
  });
});

test("Install runs winget in a console on Windows only, and the folders it installs into join PATH once they exist", () => {
  const [command, args] = installCommand("uv", "win32")!;
  assert.match(command, /cmd/i);
  assert.deepEqual(args.slice(args.indexOf("winget")), ["winget", "install", "--id", "astral-sh.uv", "-e"]);
  assert.equal(installCommand("uv", "linux"), undefined);
  assert.equal(installCommand("Repo packages", "win32"), undefined);
  const env: NodeJS.ProcessEnv = { Path: "/bin", LOCALAPPDATA: "/L", ProgramFiles: "/P" };
  const links = join("/L", "Microsoft", "WinGet", "Links");
  addInstallDirs(env, (dir) => dir === links);
  assert.equal(env.Path, ["/bin", links].join(delimiter));
  addInstallDirs(env, (dir) => dir === links);
  assert.equal(env.Path, ["/bin", links].join(delimiter), "no folder twice");
});

test("the setup tools add uv, each with Install on Windows or a download page, and the GitHub sign-in; Repair deletes the npx cache", async () => {
  const items = checkTools({ PATH: "" }, "win32", SETUP_TOOLS);
  assert.deepEqual(items.map((i) => [i.name, i.ok, i.install]).at(-1), ["uv", false, true]);
  assert.equal(checkTools({ PATH: "" }, "linux", SETUP_TOOLS).at(-1)?.page, "https://docs.astral.sh/uv/getting-started/installation/");
  assert.deepEqual(signInItem({ PATH: "" }, "linux"), [], "no GitHub sign-in without gh");
  const bin = mkdtempSync(join(tmpdir(), "gh-bin-"));
  writeFileSync(join(bin, "gh"), "");
  const conf = mkdtempSync(join(tmpdir(), "gh-conf-"));
  const ghEnv = { PATH: bin, GH_CONFIG_DIR: conf };
  assert.deepEqual(
    signInItem(ghEnv, "linux").map((i) => [i.name, i.ok, i.install]),
    [["GitHub sign-in", false, "Sign in to GitHub"]],
  );
  writeFileSync(join(conf, "hosts.yml"), "github.com:\n    user: ada\n");
  assert.ok(signInItem(ghEnv, "linux")[0].ok);
  assert.ok(ghSignedIn({ GH_TOKEN: "x" }, "linux"));
  assert.ok(!ghSignedIn({}, "win32", mkdtempSync(join(tmpdir(), "home-"))));
  const [, login] = installCommand("GitHub sign-in", "win32")!;
  assert.deepEqual(login.slice(login.indexOf("gh")), ["gh", "auth", "login", "--web", "--git-protocol", "https", "--hostname", "github.com"]);
  assert.ok(installCommand("GitHub sign-in", "linux"), "sign-in works on every platform");
  assert.equal(npxCache({ LOCALAPPDATA: "C:\\L" }, "win32"), join("C:\\L", "npm-cache", "_npx"));
  assert.equal(npxCache({ npm_config_cache: "/c" }, "linux"), join("/c", "_npx"));
  const cache = join(mkdtempSync(join(tmpdir(), "npx-")), "_npx");
  mkdirSync(join(cache, "1a2b"), { recursive: true });
  const hub = new Hub(() => ({ type: "hello" }));
  const opened: string[] = [];
  registerInstall(
    hub,
    () => ["fresh"],
    (c, a) => Promise.resolve(void opened.push([c, ...a].join(" "))),
    cache,
  );
  const got: DeskEvent[] = [];
  const client = hub.attach((e) => got.push(e));
  client.receive({ type: "setup.repair" });
  assert.ok(!existsSync(cache));
  assert.deepEqual(got.at(-1), { type: "setup", data: ["fresh"] });
  client.receive({ type: "setup.install", data: { name: "uv" } });
  if (process.platform !== "win32") assert.match(String(got.at(-1)?.data), /Install uv from https:\/\/docs\.astral\.sh/);
  assert.ok(npxBroken([{ name: "claude", error: "Cannot find module C:\\npm-cache\\_npx\\1a2b\\index.js" } as AgentStatusView]));
  assert.ok(!npxBroken([{ name: "claude", error: "no answer in 30 seconds" } as AgentStatusView]));
});

test("the setup page picks a repo or clones one, and says whether it can be set up and where it comes from", async () => {
  const clean = repo();
  execFileSync("git", ["remote", "add", "origin", "https://github.com/acme/shop.git"], { cwd: clean });
  const parent = mkdtempSync(join(tmpdir(), "clone-to-"));
  const dirty = repo();
  writeFileSync(join(dirty, "b.txt"), "b");
  const picks = [clean, dirty, parent];
  const run: Run = (command, args, cwd) => {
    if (command !== "gh") return realRun(command, args, cwd);
    if (args[0] === "api") return Promise.resolve({ code: 0, out: "acme-lead\n" });
    const dest = args[3];
    mkdirSync(dest);
    execFileSync("git", ["init", "-q"], { cwd: dest });
    return Promise.resolve({ code: 0, out: "" });
  };
  const hub = new Hub(() => ({ type: "hello" }));
  registerSetupFlow(hub, { pick: () => Promise.resolve(picks.shift()), run, open: () => Promise.resolve() });
  const got: DeskEvent[] = [];
  const client = hub.attach((e) => got.push(e));
  const next = async (type: string) => {
    for (let i = 0; i < 100 && got.at(-1)?.type !== type; i++) await new Promise((r) => setTimeout(r, 20));
    return got.at(-1)?.data;
  };
  client.receive({ type: "setup.get" });
  assert.ok((got.at(-1)?.data as { name: string }[]).some((t) => t.name === "uv"));
  client.receive({ type: "setup.pick" });
  assert.deepEqual(await next("setup.folder"), { path: clean, github: "acme/shop", name: projectName(clean), hosts: [] });
  got.length = 0;
  client.receive({ type: "setup.pick" });
  assert.equal(((await next("setup.folder")) as Folder).problem, "The repo has unsaved changes. Commit or stash them first.");
  client.receive({ type: "setup.clone", data: { github: "not a repo" } });
  assert.deepEqual(got.at(-1), { type: "error", data: "Write the repo as owner/name, as on GitHub." });
  client.receive({ type: "setup.clone", data: { github: "acme/shop" } });
  assert.deepEqual(await next("setup.folder"), { path: join(parent, "shop"), name: "shop", hosts: [] });
  client.receive({ type: "setup.whoami" });
  assert.equal(await next("setup.whoami"), "@acme-lead");
  assert.equal(cloneTarget("acme/shop", "/p"), join("/p", "shop"));
});

test("the first project step adds the project with its agent, and agent_hosts gets the defaults plus what the build needs", async () => {
  const dir = repo({ "app/pom.xml": "<project/>", "web/libman.json": "{}", "factory/wizard.yaml": "# Wizard settings\nagent: claude\n" });
  assert.deepEqual(hostHints(dir), [
    "repo.maven.apache.org",
    "repo1.maven.org",
    "services.gradle.org",
    "plugins.gradle.org",
    "api.cdnjs.com",
    "cdnjs.cloudflare.com",
  ]);
  assert.equal(projectName("/code/My Shop_2"), "my-shop-2");
  const p = { name: "shop", description: "The web shop.", agent: "claude", github: "acme/shop", hosts: ["api.cdnjs.com"] };
  assert.equal(checkProject(p), undefined);
  assert.match(checkProject({ ...p, github: "" })!, /GitHub remote/);
  assert.match(checkProject({ ...p, name: "My Shop" })!, /small letters/);
  const r = await projectStep(p).run(ctx(dir, fake().run));
  assert.ok(r.ok, r.log.join());
  const project = readFileSync(join(dir, "factory/projects/shop/project.yaml"), "utf8");
  assert.match(project, /^agent: claude$/m);
  assert.match(project, /github: acme\/shop/);
  const wizard = readFileSync(join(dir, "factory/wizard.yaml"), "utf8");
  assert.match(wizard, /^# Wizard settings$/m);
  assert.match(wizard, /- api\.cdnjs\.com/);
  assert.match(wizard, /- registry\.npmjs\.org/);
  assert.ok((await projectStep(p).run(ctx(dir, fake().run))).ok, "runs again without error");
});

test("the questions come from copier.yml, and the answers must be whole before setup can run", () => {
  const qs = questions(readFileSync(join(import.meta.dirname, "../copier.yml"), "utf8"));
  assert.deepEqual(
    qs.map((q) => q.key),
    ["organisation", "owner", "starting_mode"],
  );
  assert.deepEqual(qs[2].choices, ["manual", "auto"]);
  const good = { values: { organisation: "Acme", owner: "@acme-lead" }, name: "shop", description: "The web shop.", hosts: true };
  assert.equal(answersProblem(good, "acme/shop", qs), undefined, "starting_mode falls back to its default");
  assert.match(answersProblem({ ...good, values: { owner: "@a" } }, "acme/shop", qs)!, /Name of your organisation/);
  assert.match(answersProblem({ ...good, values: { ...good.values, owner: "acme" } }, "acme/shop", qs)!, /starts with @/);
  assert.match(answersProblem({ ...good, name: "Shop" }, "acme/shop", qs)!, /small letters/);
  assert.match(answersProblem(good, undefined, qs)!, /no GitHub remote/);
});
