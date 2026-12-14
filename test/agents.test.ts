// Tests for agents in the Wizard: reading an agent's sign-in methods and status over ACP, agent-side sign-in, the console command
// for terminal sign-in on each platform, GitHub CLI sign-in, signing out after idle time, checking each agent on its own with a time limit, finding local models in Ollama and LM Studio, the machine-local model and key choices, the setup check for tools on this machine, the recent repos list and which repo the Wizard opens, and setting a project's agent. Uses an in-process ACP agent. A new file because test/wizard.test.ts is near the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as acp from "@agentclientprotocol/sdk";
import { probe, registerAgents, signIn, terminalCommand } from "../wizard/server/signin.ts";
import { githubStatus, LOGIN, registerGitHub } from "../wizard/server/github.ts";
import { findLocalModels } from "../wizard/server/models.ts";
import { AgentChoices, NO_STORE, registerChoices } from "../wizard/server/choices.ts";
import { IdleWatch } from "../wizard/server/signout.ts";
import { readConfig } from "../wizard/server/sessions.ts";
import { createProject, originRepo, readProject, setProjectAgent } from "../wizard/server/projects.ts";
import { checkSetup, onPath } from "../wizard/server/setup.ts";
import { direct, pinnedPackage } from "../wizard/server/packages.ts";
import { cpSync, existsSync } from "node:fs";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { addRecent, isFactoryRepo, MAX_RECENT, readRecent, startRepo } from "../wizard/server/repos.ts";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const PROFILE = { command: "npx", args: ["-y", "agent@1"], env: {}, local: false };

function signInAgent(seen: { authenticated: string[]; terminal: unknown[] }) {
  return acp
    .agent({ name: "sign-in" })
    .onRequest(acp.methods.agent.initialize, ({ params }) => {
      seen.terminal.push(params.clientCapabilities?.auth?.terminal);
      return {
        protocolVersion: acp.PROTOCOL_VERSION,
        agentCapabilities: { auth: { status: {} } },
        authMethods: [
          { id: "sub", name: "Subscription", type: "terminal" as const, args: ["--cli", "auth", "login"] },
          { id: "key", name: "API key", description: "Use a key" },
        ],
      };
    })
    .onRequest(acp.methods.agent.auth.status, () => ({ state: "authenticated", accounts: [{ label: "Work", email: "a@b.dk" }] }))
    .onRequest(acp.methods.agent.authenticate, ({ params }) => (seen.authenticated.push(params.methodId), {}));
}

test("the Wizard reads an agent's sign-in methods and status, and signs in through the agent", async () => {
  const seen = { authenticated: [] as string[], terminal: [] as unknown[] };
  const connect = () => ({ target: signInAgent(seen) });
  const status = await probe(connect, "claude", PROFILE, ".");
  assert.equal(status.state, "authenticated");
  assert.deepEqual(status.accounts, ["a@b.dk"]);
  assert.deepEqual(status.methods.map((m) => [m.id, m.terminal, m.args.join(" ")]), [["sub", true, "--cli auth login"], ["key", false, ""]]);
  assert.equal(seen.terminal[0], true);
  assert.equal(await signIn(connect, PROFILE, status.methods[1], "."), true);
  assert.deepEqual(seen.authenticated, ["key"]);

  const broken = await probe(() => { throw new Error("npx not found"); }, "codex", PROFILE, ".");
  assert.deepEqual([broken.state, broken.error], ["unknown", "npx not found"]);
});

test("each agent is checked on its own, and one that never answers shows an error on its own row", async () => {
  const silent = () => acp.agent({ name: "silent" }).onRequest(acp.methods.agent.initialize, () => new Promise<never>(() => undefined));
  const stuck = await probe(() => ({ target: silent() }), "codex", PROFILE, ".", 100);
  assert.match(stuck.error ?? "", /no answer in 0.1 seconds/);

  const handlers: Record<string, (e: { data?: unknown }, reply: (e: { type: string; data: unknown }) => void) => void> = {};
  const hub = { on: (type: string, fn: (typeof handlers)[string]) => (handlers[type] = fn), broadcast: () => undefined };
  const profiles = { claude: PROFILE, codex: { ...PROFILE, args: ["stuck"] } };
  const connect = (p: { args: string[] }) => ({ target: p.args[0] === "stuck" ? silent() : signInAgent({ authenticated: [], terminal: [] }) });
  registerAgents(hub as never, { default: "claude", profiles }, ".", connect as never, 0.2);
  const sent: { type: string; data: { name: string; state: string; error?: string } }[] = [];
  handlers["agents.get"]({}, (e) => sent.push(e as (typeof sent)[number]));
  assert.deepEqual(sent[0].type, "agents");
  assert.deepEqual((sent[0].data as unknown as { state: string; default?: boolean }[]).map((a) => [a.state, !!a.default]), [["checking", true], ["checking", false]]);
  for (let i = 0; i < 100 && sent.length < 3; i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(sent.slice(1).map((e) => [e.type, e.data.name, e.data.state, !!e.data.error]), [["agents.one", "claude", "authenticated", false], ["agents.one", "codex", "unknown", true]]);

  const { reduce, initial, signInText, agentReady } = await import("../wizard/ui/state.ts");
  const checking = reduce(initial, sent[0] as never);
  assert.equal(signInText(checking.agents![1]), "Checking…");
  assert.equal(agentReady(checking.agents![0]), false);
  const done = sent.slice(1).reduce((s, e) => reduce(s, e as never), checking);
  assert.match(signInText(done.agents![1]), /^Could not start: no answer/);
  assert.equal(signInText(done.agents![0]), "Signed in as a@b.dk.");

  const { agentOption } = await import("../wizard/ui/state.ts");
  assert.deepEqual([...checking.agents!, ...done.agents!].map((a) => agentOption(a)), ["claude (default) · checking", "codex · checking", "claude (default) · signed in", "codex · can't start"]);
  const local = { name: "local", local: true, state: "unknown", accounts: [], methods: [] };
  assert.equal(agentOption(local), "local · no model server");
  assert.equal(agentOption(local, { ollama: true, lmstudio: false, models: [] }), "local · ready");
  assert.equal(agentOption({ ...local, local: false, name: "beta", state: "unauthenticated" }), "beta · not signed in");

  const { leadBlocker } = await import("../wizard/ui/state.ts");
  const project = (agent?: string) => ({ ...done, projects: [{ name: "p", agent } as never] });
  assert.equal(leadBlocker(project(), "p"), undefined);
  assert.equal(leadBlocker(project("codex"), "p"), "Set up codex on the Project page first.");
  assert.equal(leadBlocker({ ...checking, projects: [{ name: "p", agent: "codex" } as never] }, "p"), undefined);
});

test("the Agents view shows whether the GitHub CLI is installed and signed in, and signs in through gh in a console", async () => {
  const answers: Record<string, { code: number | "missing"; out: string }> = {
    missing: { code: "missing", out: "" },
    out: { code: 1, out: "You are not logged into any GitHub hosts. To log in, run: gh auth login" },
    bad: { code: 1, out: "github.com\n  X Failed to log in to github.com using token (GH_TOKEN)\n  - The token in GH_TOKEN is invalid." },
    in: { code: 0, out: "github.com\n  ✓ Logged in to github.com account lauPhilip (keyring)" },
  };
  const status = (k: string) => githubStatus(async () => answers[k]);
  assert.deepEqual(await status("missing"), { installed: false, signedIn: false });
  assert.deepEqual(await status("out"), { installed: true, signedIn: false });
  assert.deepEqual(await status("bad"), { installed: true, signedIn: false, error: "Failed to log in to github.com using token (GH_TOKEN)" });
  assert.deepEqual(await status("in"), { installed: true, signedIn: true, account: "lauPhilip" });

  const handlers: Record<string, (e: unknown, reply: (e: { type: string; data: unknown }) => void) => void> = {};
  const sent: { type: string; data: unknown }[] = [];
  let key = "out";
  const opened: string[][] = [];
  const hub = { on: (t: string, fn: (typeof handlers)[string]) => (handlers[t] = fn), broadcast: (e: { type: string; data: unknown }) => sent.push(e) };
  registerGitHub(hub as never, async () => answers[key], async (command, args) => void (opened.push([command, ...args]), (key = "in")));
  handlers["github.signin"]({}, () => undefined);
  for (let i = 0; i < 50 && sent.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(opened[0].join(" ").includes(LOGIN.join(" ")));
  assert.deepEqual(sent[0], { type: "github", data: { installed: true, signedIn: true, account: "lauPhilip" } });

  const { reduce, initial, githubText } = await import("../wizard/ui/state.ts");
  const waiting = reduce(initial, { type: "github.signin" });
  assert.equal(waiting.signingIn, "github");
  const back = reduce(waiting, sent[0] as never);
  assert.deepEqual([back.signingIn, githubText(back.github)], [undefined, "Signed in as lauPhilip."]);
  assert.match(githubText({ installed: false, signedIn: false }), /cli\.github\.com/);
});

test("terminal sign-in runs the agent's login in its own console window", () => {
  const method = { id: "sub", name: "Claude Login", description: "", terminal: true, args: ["--cli", "auth", "login"], env: {} };
  const [win, winArgs] = terminalCommand(PROFILE, method, "win32");
  assert.match(win, /cmd\.exe$/i);
  assert.deepEqual(winArgs.slice(2), ["start", '"Claude Login"', "/wait", "cmd", "/c", "npx", "-y", "agent@1", "--cli", "auth", "login"]);
  assert.deepEqual(terminalCommand(PROFILE, method, "linux"), ["x-terminal-emulator", ["-e", "npx", "-y", "agent@1", "--cli", "auth", "login"]]);
});

test("a pinned npx agent starts with node from the Wizard's folder once installed, and through npx until then", () => {
  const dir = mkdtempSync(join(tmpdir(), "packages-"));
  const agent = { command: "npx", args: ["-y", "@acme/agent-acp@1.2.3", "--acp"], env: { A: "1" } };
  assert.deepEqual(pinnedPackage(agent), { spec: "@acme/agent-acp@1.2.3", name: "@acme/agent-acp", rest: ["--acp"] });
  assert.equal(pinnedPackage({ command: "npx", args: ["-y", "agent@latest"] }), undefined);
  assert.equal(pinnedPackage({ command: "node", args: ["agent.js"] }), undefined);
  const later: unknown[] = [];
  assert.equal(direct(agent, dir, (a) => later.push(a)), agent);
  assert.deepEqual(later, [agent]);
  const root = join(dir, "_acme_agent-acp_1.2.3", "node_modules", "@acme", "agent-acp");
  mkdirSync(join(root, "dist"), { recursive: true });
  writeFileSync(join(root, "dist/index.js"), "");
  writeFileSync(join(root, "package.json"), JSON.stringify({ version: "1.2.2", bin: { "agent-acp": "dist/index.js" } }));
  assert.equal(direct(agent, dir), agent, "another version installed is not used");
  writeFileSync(join(root, "package.json"), JSON.stringify({ version: "1.2.3", bin: { "agent-acp": "dist/index.js" } }));
  assert.deepEqual(direct(agent, dir), { command: "node", args: [join(root, "dist/index.js"), "--acp"], env: { A: "1" } });
  rmSync(dir, { recursive: true, force: true });
});

test("the Wizard finds local models in Ollama and LM Studio and marks the ones too big for free memory", async () => {
  const GB = 1024 ** 3;
  const answers: Record<string, unknown> = {
    "http://localhost:11434/api/tags": { models: [{ name: "qwen3:4b", size: 2.5 * GB }, { name: "qwen3-coder:30b", size: 19 * GB }] },
    "http://localhost:1234/v1/models": { data: [{ id: "devstral-small" }] },
  };
  const get = async (url: string) => (url in answers ? { ok: true, json: async () => answers[url] } : Promise.reject(new Error("down")));
  const found = await findLocalModels(get, 4 * GB, 16 * GB);
  assert.deepEqual([found.ollama, found.lmstudio], [true, true]);
  assert.deepEqual(found.models.map((m) => [m.server, m.id, m.fits]), [["ollama", "qwen3:4b", true], ["ollama", "qwen3-coder:30b", false], ["lmstudio", "devstral-small", true]]);
  assert.match(found.models[1].reason ?? "", /needs about 22\.8 GB, 4\.0 GB free/);
  delete answers["http://localhost:1234/v1/models"];
  const onlyOllama = await findLocalModels(get, 4 * GB, 16 * GB);
  assert.deepEqual([onlyOllama.lmstudio, onlyOllama.models.length], [false, 2]);
});

test("machine-local choices set the model and an encrypted API key in the agent's env, can be cleared, and are never saved as plain text without a secure store", () => {
  const file = join(mkdtempSync(join(tmpdir(), "choices-")), "agents.json");
  const reverse = (t: string) => [...t].reverse().join("");
  const choices = new AgentChoices(file, { encrypt: reverse, decrypt: reverse });
  const { agents } = readConfig(".");
  choices.setModel("local", "qwen3:4b");
  choices.setKey("codex", "sk-123");
  choices.apply(agents);
  assert.equal(agents.profiles.local.env?.ANTHROPIC_MODEL, "qwen3:4b");
  assert.equal(agents.profiles.codex.env?.OPENAI_API_KEY, "sk-123");
  assert.ok(!readFileSync(file, "utf8").includes("sk-123"));
  assert.deepEqual(choices.summary(), { models: { local: "qwen3:4b" }, keys: ["codex"] });
  assert.deepEqual([agents.profiles.claude.env?.CLAUDE_CONFIG_DIR, agents.profiles.codex.env?.CODEX_HOME], [choices.home("claude"), choices.home("codex")]);
  assert.ok(existsSync(choices.home("codex")) && choices.home("gemini").startsWith(dirname(file)) && !agents.profiles.local.env?.CLAUDE_CONFIG_DIR);
  writeFileSync(join(choices.home("claude"), ".credentials.json"), "{}");
  choices.signOut(agents);
  assert.ok(!existsSync(join(choices.home("claude"), ".credentials.json")) && existsSync(choices.home("claude")));
  assert.deepEqual([choices.summary(), agents.profiles.codex.env?.OPENAI_API_KEY], [{ models: { local: "qwen3:4b" }, keys: [] }, undefined]);
  choices.setKey("codex", "sk-123");
  choices.setModel("local", "");
  choices.setKey("codex", "");
  choices.apply(agents);
  assert.equal(agents.profiles.local.env?.ANTHROPIC_MODEL, "qwen3-coder:30b");
  assert.equal(agents.profiles.codex.env?.OPENAI_API_KEY, undefined);

  const handlers: Record<string, (e: { data?: unknown }, reply: (e: { type: string; data: unknown }) => void) => void> = {};
  const locked = new AgentChoices(file, { encrypt: () => { throw new Error(NO_STORE); }, decrypt: reverse });
  registerChoices({ on: (t: string, fn: (typeof handlers)[string]) => (handlers[t] = fn) } as never, locked, agents);
  const replies: { type: string; data: unknown }[] = [];
  handlers["agents.key"]({ data: { name: "codex", key: "sk-456" } }, (e) => replies.push(e));
  assert.deepEqual(replies, [{ type: "error", data: NO_STORE }]);
  assert.ok(!readFileSync(file, "utf8").includes("sk-456") && locked.summary().keys.length === 0);
});

test("the Wizard warns, then signs out after idle time or a screen lock, once until someone is back, never while an agent runs or just after it opens", async () => {
  let idle = 0;
  let now = 0;
  let running = false;
  let lock = () => undefined as void;
  const done: string[] = [];
  const warned: number[] = [];
  const source = { seconds: () => idle, onLock: (fn: () => void) => void (lock = fn) };
  const watch = new IdleWatch({ minutes: 30, onLock: true }, source, () => running, async (reason) => void done.push(reason), (s) => warned.push(s), () => now);
  watch.start();
  idle = 1900;
  await watch.check();
  assert.deepEqual(done, []);
  for (const seconds of [60, 1700, 1750, 1800, 1900]) {
    idle = seconds;
    now = seconds * 1000;
    await watch.check();
  }
  assert.deepEqual([warned, done], [[100], ["idle"]]);
  idle = 5;
  await watch.check();
  lock();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(done, ["idle", "lock"]);
  idle = 5;
  await watch.check();
  running = true;
  idle = 1900;
  await watch.check();
  lock();
  await new Promise((r) => setImmediate(r));
  running = false;
  await watch.check();
  assert.deepEqual([done, warned], [["idle", "lock"], [100]]);
  watch.stop();
  const off = new IdleWatch({ minutes: 0, onLock: false }, source, () => false, async () => void done.push("off"), () => undefined);
  off.start();
  assert.equal(done.length, 2);
  assert.deepEqual(readConfig(".").signOut, { minutes: 30, onLock: true });
  assert.equal(readConfig(".").checkSeconds, 60);
  assert.equal(readConfig(".").agentHosts?.[0], "api.anthropic.com");
  const open = mkdtempSync(join(tmpdir(), "agent-hosts-"));
  mkdirSync(join(open, "factory"));
  writeFileSync(join(open, "factory/wizard.yaml"), "agent_hosts: any\n");
  assert.equal(readConfig(open).agentHosts, undefined);
});

test("setting a project's agent writes project.yaml, keeps its comments, and refuses unknown agents; New project writes a valid project and finds the GitHub repo of origin", () => {
  const repo = mkdtempSync(join(tmpdir(), "project-agent-"));
  cpSync("factory/projects/factory", join(repo, "factory/projects/factory"), { recursive: true });
  const file = join(repo, "factory/projects/factory/project.yaml");
  setProjectAgent(repo, "factory", "codex", ["claude", "codex"]);
  assert.equal(readProject(repo, "factory").agent, "codex");
  assert.match(readFileSync(file, "utf8"), /^# Factory Wizard project/);
  setProjectAgent(repo, "factory", "", ["claude", "codex"]);
  assert.equal(readProject(repo, "factory").agent, undefined);
  const made = createProject(repo, "invoices", "Invoice app for finance", "acme/invoices");
  assert.deepEqual([made.name, made.description, made.repos, made.threads.approval], ["invoices", "Invoice app for finance", [{ github: "acme/invoices", main: true }], "ask"]);
  assert.match(made.context, /## Goal\n\nInvoice app for finance/);
  assert.throws(() => createProject(repo, "invoices", "again", "acme/invoices"), /already exists/);
  assert.throws(() => createProject(repo, "Bad Name", "x", "acme/x"), /small letters/);
  assert.throws(() => createProject(repo, "ok", "x", "not a repo"), /owner\/name/);
  assert.equal(originRepo(repo), "");
  execFileSync("git", ["init", "-q"], { cwd: repo });
  for (const url of ["https://github.com/acme/shop.git", "git@github.com:acme/shop.git", "https://github.com/acme/shop"]) {
    execFileSync("git", ["config", "remote.origin.url", url], { cwd: repo });
    assert.equal(originRepo(repo), "acme/shop");
  }
  assert.throws(() => setProjectAgent(repo, "factory", "gpt", ["claude"]), /no agent profile "gpt"/);
  assert.throws(() => setProjectAgent(repo, "../x", "claude", ["claude"]), /bad project name/);
});

test("the setup check finds tools on PATH, with Windows extensions, and the repo's packages", () => {
  const bin = mkdtempSync(join(tmpdir(), "bin-"));
  const repo = mkdtempSync(join(tmpdir(), "repo-"));
  writeFileSync(join(bin, "git"), "");
  writeFileSync(join(bin, "npx.cmd"), "");
  assert.deepEqual([onPath("git", { PATH: bin }, "linux"), onPath("gh", { PATH: bin }, "linux")], [true, false]);
  assert.deepEqual([onPath("npx", { Path: bin, PATHEXT: ".EXE;.CMD" }, "win32"), onPath("npx", { PATH: bin }, "linux")], [true, false]);
  const missing = (env: NodeJS.ProcessEnv) => checkSetup(repo, env, "linux").filter((i) => !i.ok).map((i) => i.name);
  assert.deepEqual(missing({ PATH: bin }), ["Node", "npx", "GitHub CLI"], "a repo with no package.json uses the Wizard's own CLI");
  writeFileSync(join(repo, "package.json"), "{}");
  assert.deepEqual(missing({ PATH: bin }), ["Node", "npx", "GitHub CLI", "Repo packages"]);
  mkdirSync(join(repo, "node_modules", "tsx"), { recursive: true });
  assert.deepEqual(missing({}), ["Node", "npx", "git", "GitHub CLI"]);
});

test("the Wizard opens --repo, else the checkout it runs in, else the last repo; the recent list keeps 5 factory repos, newest first", () => {
  const root = mkdtempSync(join(tmpdir(), "repos-"));
  const repo = (name: string, factory = true) => {
    const path = join(root, name);
    mkdirSync(factory ? join(path, "factory") : path, { recursive: true });
    return path;
  };
  const file = join(root, "app", "repos.json");
  const plain = repo("plain", false);
  assert.equal(isFactoryRepo(plain), false);
  assert.equal(startRepo(undefined, plain, true, file), undefined);
  const names = ["a", "b", "c", "d", "e", "f"].map((n) => repo(n));
  for (const path of names) addRecent(file, path);
  addRecent(file, names[2]);
  assert.deepEqual(readRecent(file), [names[2], names[5], names[4], names[3], names[1]]);
  assert.equal(readRecent(file).length, MAX_RECENT);
  rmSync(names[5], { recursive: true });
  assert.deepEqual(readRecent(file), [names[2], names[4], names[3], names[1]]);
  assert.equal(startRepo(undefined, names[0], true, file), names[2]);
  assert.equal(startRepo(undefined, names[0], false, file), names[0]);
  assert.equal(startRepo(plain, names[0], true, file), plain);
});
