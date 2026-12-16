// Tests for thread capacity in wizard/server/capacity.ts and its use in Sessions: threads past max_threads wait as queued, start oldest
// first when a slot frees, and log thread.queued and thread.dequeued with the wait. A new file because test/wizard.test.ts is at 300 lines.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as acp from "@agentclientprotocol/sdk";
import { readMax, Slots } from "../wizard/server/capacity.ts";
import { Hub, type DeskEvent } from "../wizard/server/hub.ts";
import { DEFAULT_CONFIG, readConfig, Sessions } from "../wizard/server/sessions.ts";

test("slots run up to the limit, queue the rest and start them oldest first", async () => {
  let now = 1000;
  const slots = new Slots(2, () => now);
  assert.equal(slots.take("a").queued, false);
  assert.equal(slots.take("b").queued, false);
  const c = slots.take("c");
  const d = slots.take("d");
  assert.ok(c.queued && d.queued);
  assert.deepEqual([slots.position("c"), slots.position("d"), slots.position("a")], [1, 2, 0]);
  now = 4000;
  slots.release("a");
  assert.equal(await c.ready, 3000);
  slots.release("d");
  assert.equal(await d.ready, -1);
  slots.release("nobody");
  assert.deepEqual(slots.counts, { running: 2, queued: 0 });
});

test("max_threads is a positive whole number, 3 when unset or wrong", () => {
  assert.deepEqual([readMax(undefined), readMax(1), readMax("2"), readMax(0), readMax(-1), readMax(1.5), readMax("x")], [3, 1, 2, 3, 3, 3, 3]);
  assert.equal(readConfig(".").maxThreads, 3);
});

const metas: { systemPrompt?: unknown }[] = [];
const agent = () =>
  acp
    .agent({ name: "fake-thread" })
    .onRequest(acp.methods.agent.initialize, () => ({ protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: {} }))
    .onRequest(acp.methods.agent.session.new, ({ params }) => (metas.push(params._meta ?? {}), { sessionId: "t" }))
    .onRequest(acp.methods.agent.session.prompt, () => ({ stopReason: "end_turn" as const }));

test("a thread past max_threads waits as queued, starts when one closes, and the wait is logged; a slim profile's threads start slim", async () => {
  const repo = mkdtempSync(join(tmpdir(), "wizard-cap-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" });
  git("init", "-q");
  writeFileSync(join(repo, "a.ts"), "export {};\n");
  git("add", ".");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init");
  const events: DeskEvent[] = [];
  const hub = new Hub(() => ({ type: "hello" }));
  hub.broadcast = (e) => void events.push(e);
  let connects = 0;
  const agents = { default: "small", profiles: { small: { command: "small-agent", args: [], local: true, slim: true } } };
  const sessions = new Sessions(repo, hub, { ...DEFAULT_CONFIG, maxThreads: 1, agents }, () => (connects++, { target: agent() }));
  const first = await sessions.start("First task");
  const second = await sessions.start("Second task");
  assert.equal(connects, 1);
  assert.deepEqual(
    sessions.list().map((t) => t.state),
    ["working", "queued"],
  );
  assert.deepEqual(events.find((e) => e.type === "thread.queued")?.data, {
    branch: sessions.list()[1].branch,
    prompt: "Second task",
    running: 1,
    queued: 1,
    max: 1,
  });
  await sessions.close(first);
  for (let i = 0; i < 100 && !events.some((e) => e.type === "session.started" && e.session === second); i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(connects, 2);
  assert.match(String(metas[0].systemPrompt), /^You are a coding agent/);
  assert.equal((events.find((e) => e.type === "session.started")?.data as { slim?: boolean }).slim, true);
  const third = await sessions.start("Third task");
  await sessions.close(third);
  await sessions.closeAll();
  assert.equal(connects, 2);
  const log = (id: string) =>
    readFileSync(join(repo, ".factory/wizard", `${id}.jsonl`), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  const dequeued = log(second).find((e) => e.type === "thread.dequeued");
  assert.equal(typeof dequeued.data.seconds, "number");
  assert.equal(dequeued.actor, "wizard");
  assert.ok(!log(third).some((e) => e.type === "thread.dequeued"));
});
