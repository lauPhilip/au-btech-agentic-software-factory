// Tests for agents in the Wizard: reading an agent's sign-in methods and status over ACP, agent-side sign-in, the console command
// for terminal sign-in on each platform, and finding local models in Ollama and LM Studio. Uses an in-process ACP agent. A new file because test/wizard.test.ts is near the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as acp from "@agentclientprotocol/sdk";
import { probe, signIn, terminalCommand } from "../wizard/server/signin.ts";
import { findLocalModels } from "../wizard/server/models.ts";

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
