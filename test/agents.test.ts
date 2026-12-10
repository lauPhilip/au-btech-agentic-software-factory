// Tests for agent sign-in in the Wizard: reading an agent's sign-in methods and status over ACP, agent-side sign-in, and the console command
// for terminal sign-in on each platform. Uses an in-process ACP agent. A new file because test/wizard.test.ts is near the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as acp from "@agentclientprotocol/sdk";
import { probe, signIn, terminalCommand } from "../wizard/server/signin.ts";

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
