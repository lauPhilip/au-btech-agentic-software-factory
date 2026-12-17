// Tests for signing out of agents in the Wizard: a warning, then sign-out after idle time or a screen lock, once. A sign-in that is still
// running counts as busy, so the idle sign-out never undoes it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { IdleWatch } from "../wizard/server/signout.ts";
import { registerAgents } from "../wizard/server/signin.ts";
import * as acp from "@agentclientprotocol/sdk";
import { readConfig } from "../wizard/server/sessions.ts";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("the Wizard warns, then signs out after idle time or a screen lock, once until someone is back, never while an agent runs or just after it opens", async () => {
  let idle = 0;
  let now = 0;
  let running = false;
  let lock = () => undefined as void;
  const done: string[] = [];
  const warned: number[] = [];
  const source = { seconds: () => idle, onLock: (fn: () => void) => void (lock = fn) };
  const watch = new IdleWatch(
    { minutes: 30, onLock: true },
    source,
    () => running,
    async (reason) => void done.push(reason),
    (s) => warned.push(s),
    () => now,
  );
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
  const off = new IdleWatch(
    { minutes: 0, onLock: false },
    source,
    () => false,
    async () => void done.push("off"),
    () => undefined,
  );
  off.start();
  assert.equal(done.length, 2);
  assert.deepEqual(readConfig(".").signOut, { minutes: 30, onLock: true });
  assert.equal(readConfig(".").checkSeconds, 60);
  assert.equal(readConfig(".").agentHosts?.[0], "api.anthropic.com");
  assert.ok(["registry.npmjs.org", "api.nuget.org", "pypi.org"].every((h) => readConfig(".").agentHosts?.includes(h)));
  const open = mkdtempSync(join(tmpdir(), "agent-hosts-"));
  mkdirSync(join(open, "factory"));
  writeFileSync(join(open, "factory/wizard.yaml"), "agent_hosts: any\n");
  assert.equal(readConfig(open).agentHosts, undefined);
});

test("a running sign-in counts as busy until it ends", async () => {
  let finish: (() => void) | undefined;
  const agent = () =>
    acp
      .agent({ name: "slow-login" })
      .onRequest(acp.methods.agent.initialize, () => ({ protocolVersion: acp.PROTOCOL_VERSION, authMethods: [{ id: "web", name: "Web" }] }))
      .onRequest(acp.methods.agent.authenticate, () => new Promise<object>((done) => (finish = () => done({}))));
  const handlers: Record<string, (e: { data?: unknown }, reply: (e: unknown) => void) => void> = {};
  const hub = { on: (type: string, fn: (typeof handlers)[string]) => (handlers[type] = fn), broadcast: () => undefined };
  const profile = { command: "x", args: [], env: {}, local: false };
  const signing = registerAgents(hub as never, { default: "claude", profiles: { claude: profile } }, ".", (() => ({ target: agent() })) as never, 5);
  assert.equal(signing(), false);
  handlers["agents.signin"]({ data: { name: "claude", method: "web" } }, () => undefined);
  assert.equal(signing(), true);
  for (let i = 0; i < 200 && !finish; i++) await new Promise((r) => setTimeout(r, 10));
  finish!();
  for (let i = 0; i < 100 && signing(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(signing(), false);
});
