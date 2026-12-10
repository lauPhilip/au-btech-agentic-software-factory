// Tests for agents in the Wizard: reading an agent's sign-in methods and status over ACP, agent-side sign-in, the console command
// for terminal sign-in on each platform, finding local models in Ollama and LM Studio, the machine-local model and key choices, the recent repos list and which repo the Wizard opens, and setting a project's agent. Uses an in-process ACP agent. A new file because test/wizard.test.ts is near the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as acp from "@agentclientprotocol/sdk";
import { probe, signIn, terminalCommand } from "../wizard/server/signin.ts";
import { findLocalModels } from "../wizard/server/models.ts";
import { AgentChoices } from "../wizard/server/choices.ts";
import { readConfig } from "../wizard/server/sessions.ts";
import { readProject, setProjectAgent } from "../wizard/server/projects.ts";
import { cpSync } from "node:fs";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addRecent, isFactoryRepo, MAX_RECENT, readRecent, startRepo } from "../wizard/server/repos.ts";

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

test("terminal sign-in runs the agent's login in its own console window", () => {
  const method = { id: "sub", name: "Claude Login", description: "", terminal: true, args: ["--cli", "auth", "login"], env: {} };
  const [win, winArgs] = terminalCommand(PROFILE, method, "win32");
  assert.match(win, /cmd\.exe$/i);
  assert.deepEqual(winArgs.slice(2), ["start", '"Claude Login"', "/wait", "cmd", "/c", "npx", "-y", "agent@1", "--cli", "auth", "login"]);
  assert.deepEqual(terminalCommand(PROFILE, method, "linux"), ["x-terminal-emulator", ["-e", "npx", "-y", "agent@1", "--cli", "auth", "login"]]);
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

test("machine-local choices set the model and an encrypted API key in the agent's env, and can be cleared", () => {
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
  choices.setModel("local", "");
  choices.setKey("codex", "");
  choices.apply(agents);
  assert.equal(agents.profiles.local.env?.ANTHROPIC_MODEL, "qwen3-coder:30b");
  assert.equal(agents.profiles.codex.env?.OPENAI_API_KEY, undefined);
});

test("setting a project's agent writes project.yaml, keeps its comments, and refuses unknown agents", () => {
  const repo = mkdtempSync(join(tmpdir(), "project-agent-"));
  cpSync("factory/projects/factory", join(repo, "factory/projects/factory"), { recursive: true });
  const file = join(repo, "factory/projects/factory/project.yaml");
  setProjectAgent(repo, "factory", "codex", ["claude", "codex"]);
  assert.equal(readProject(repo, "factory").agent, "codex");
  assert.match(readFileSync(file, "utf8"), /^# Factory Wizard project/);
  setProjectAgent(repo, "factory", "", ["claude", "codex"]);
  assert.equal(readProject(repo, "factory").agent, undefined);
  assert.throws(() => setProjectAgent(repo, "factory", "gpt", ["claude"]), /no agent profile "gpt"/);
  assert.throws(() => setProjectAgent(repo, "../x", "claude", ["claude"]), /bad project name/);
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
