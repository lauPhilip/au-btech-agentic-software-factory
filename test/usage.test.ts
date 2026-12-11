// Tests for cost per thread: the runner logs agent.usage after each turn with run time and the tokens the agent reports, and the
// Wizard UI adds the turns up into a short label with tokens, minutes and the cost the agent sends. Uses an in-process ACP agent.
// Also the budget per thread: a thread that reaches its minutes or tokens is paused with budget.hit until a person adds budget.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as acp from "@agentclientprotocol/sdk";
import { Ajv2020 } from "ajv/dist/2020.js";
import { AgentRunner, turnUsage } from "../wizard/server/runner.ts";
import { event } from "../wizard/server/log.ts";
import { addTurn, initial, reduce, usageLabel } from "../wizard/ui/state.ts";
import { DEFAULT_BUDGET, Guard, readBudget } from "../wizard/server/budget.ts";
import { nextState } from "../wizard/server/states.ts";
import { blockedReason } from "../wizard/ui/blocked.ts";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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

test("the budget is 60 agent minutes per thread unless factory/wizard.yaml says otherwise", () => {
  const repo = mkdtempSync(join(tmpdir(), "budget-"));
  assert.deepEqual(readBudget(repo), DEFAULT_BUDGET);
  mkdirSync(join(repo, "factory"));
  writeFileSync(join(repo, "factory/wizard.yaml"), "budget:\n  thread_minutes: 30\n  thread_tokens: 200000\n");
  assert.deepEqual(readBudget(repo), { threadMinutes: 30, threadTokens: 200000 });
  writeFileSync(join(repo, "factory/wizard.yaml"), "budget:\n  thread_minutes: -1\n");
  assert.equal(readBudget(repo).threadMinutes, 60);
});

test("a thread over its tokens gets no more prompts until a person adds budget", async () => {
  const sent: string[] = [];
  const seen: [string, unknown][] = [];
  const guard = new Guard({ threadMinutes: 0, threadTokens: 1000 }, async (t) => void sent.push(t), async () => undefined, (type, data) => void seen.push([type, data]));
  await guard.prompt("first");
  guard.usage({ seconds: 5, tokens: { total: 1500 } });
  assert.equal(guard.settle()?.limit, "tokens");
  await guard.prompt("fix the checks");
  assert.deepEqual(sent, ["first"]);
  assert.deepEqual(seen, [["budget.hit", { limit: "tokens", used: 1500, cap: 1000, grants: 1 }]]);
  guard.add();
  await guard.prompt("go on");
  assert.deepEqual(sent, ["first", "go on"]);
  assert.deepEqual(seen[1], ["budget.added", { grants: 2, minutes: 0, tokens: 2000 }]);
  const valid = new Ajv2020().compile(JSON.parse(readFileSync("factory/events.schema.json", "utf8")));
  for (const [type, data] of seen) assert.ok(valid(event("s", type, data)), type);
});

test("a turn that runs past the minutes is stopped and the thread shows as blocked", async () => {
  let stopped = false;
  const seen: string[] = [];
  const guard = new Guard({ threadMinutes: 0.001, threadTokens: 0 }, () => new Promise((done) => setTimeout(done, 300)), async () => void (stopped = true), (type) => void seen.push(type));
  await guard.prompt("long work");
  assert.ok(stopped);
  assert.deepEqual(seen, []);
  guard.settle();
  assert.deepEqual(seen, ["budget.hit"]);
  assert.equal(guard.hit?.limit, "minutes");
  assert.equal(nextState("working", { type: "budget.hit" }), "blocked");
  assert.equal(nextState("blocked", { type: "budget.added" }), "idle");
});

test("the thread shows how much budget it used and why it is blocked", () => {
  let state = reduce(initial, { type: "budget.hit", session: "t", data: { limit: "tokens", used: 1500, cap: 1000, grants: 1 } });
  assert.equal(state.threads.t.gap, "Budget used: 1500 of 1000 tokens. Add more or stop the thread.");
  assert.equal(blockedReason({ ...state.threads.t, state: "blocked" }), "Needs a person: Budget used: 1500 of 1000 tokens. Add more or stop the thread.");
  state = reduce(state, { type: "budget.added", session: "t", data: { grants: 2, minutes: 120, tokens: 2000 } });
  assert.equal(state.threads.t.gap, undefined);
});
