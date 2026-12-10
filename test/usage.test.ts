// Tests for cost per thread: the runner logs agent.usage after each turn with run time and the tokens the agent reports, and the
// Wizard UI adds the turns up into a short label with tokens, minutes and the cost the agent sends. Uses an in-process ACP agent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as acp from "@agentclientprotocol/sdk";
import { Ajv2020 } from "ajv/dist/2020.js";
import { AgentRunner, turnUsage } from "../wizard/server/runner.ts";
import { event } from "../wizard/server/log.ts";
import { addTurn, initial, reduce, usageLabel } from "../wizard/ui/state.ts";

test("turn usage has the run time, and tokens only when the agent sends them", () => {
  assert.deepEqual(turnUsage(1234), { seconds: 1.2 });
  assert.deepEqual(turnUsage(500, { inputTokens: 10, outputTokens: 5, cachedReadTokens: 3, totalTokens: 18 }), { seconds: 0.5, tokens: { input: 10, output: 5, cached: 3, total: 18 } });
  assert.deepEqual(turnUsage(0, { inputTokens: 10, outputTokens: 5 }).tokens, { input: 10, output: 5, cached: 0, total: 15 });
});

test("the runner logs agent.usage before agent.stop, in the event schema", async () => {
  const agent = acp
    .agent({ name: "fake" })
    .onRequest(acp.methods.agent.initialize, () => ({ protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: {} }))
    .onRequest(acp.methods.agent.session.new, () => ({ sessionId: "s" }))
    .onRequest(acp.methods.agent.session.prompt, () => ({ stopReason: "end_turn" as const, usage: { inputTokens: 1000, outputTokens: 500, totalTokens: 1500 } }));
  const seen: [string, unknown][] = [];
  const runner = new AgentRunner(".", (type, data) => void seen.push([type, data]), async () => ({ outcome: "cancelled" }));
  await runner.start(agent);
  await runner.prompt("hi");
  await runner.close();
  assert.deepEqual(seen.map(([t]) => t), ["agent.usage", "agent.stop"]);
  const usage = seen[0][1] as { seconds: number; tokens: unknown };
  assert.equal(typeof usage.seconds, "number");
  assert.deepEqual(usage.tokens, { input: 1000, output: 500, cached: 0, total: 1500 });
  const valid = new Ajv2020().compile(JSON.parse(readFileSync("factory/events.schema.json", "utf8")));
  assert.ok(valid(event("s", "agent.usage", usage)), JSON.stringify(valid.errors));
});

test("the thread header adds turns up into tokens, time and the agent's own cost", () => {
  assert.equal(usageLabel(undefined), "");
  const two = addTurn(addTurn(undefined, { seconds: 50, tokens: { total: 1500 } }), { seconds: 40 });
  assert.deepEqual(two, { seconds: 90, tokens: 1500, turns: 2 });
  assert.equal(usageLabel(two), "2k tokens, 2 min");
  assert.equal(usageLabel({ seconds: 12, tokens: 0, turns: 1 }), "12 s");
  assert.equal(usageLabel({ seconds: 3600, tokens: 250_400, turns: 4 }), "250k tokens, 60 min");
  let state = reduce(initial, { type: "agent.usage", session: "t", data: { seconds: 3, tokens: { total: 800 } } });
  state = reduce(state, { type: "agent.update", session: "t", data: { sessionUpdate: "usage_update", used: 800, size: 1000, cost: { amount: 0.25, currency: "USD" } } });
  assert.equal(usageLabel(state.threads.t.usage), "800 tokens, 3 s, 0.25 USD");
});
