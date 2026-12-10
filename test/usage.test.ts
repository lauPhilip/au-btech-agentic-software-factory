// Tests for cost per thread: the runner logs agent.usage after each turn with run time and the tokens the agent reports,
// in the shape of factory/events.schema.json. Uses an in-process ACP agent. A new file because test/wizard.test.ts is at 300 lines.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as acp from "@agentclientprotocol/sdk";
import { Ajv2020 } from "ajv/dist/2020.js";
import { AgentRunner, turnUsage } from "../wizard/server/runner.ts";
import { event } from "../wizard/server/log.ts";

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
