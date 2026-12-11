// Unit tests for the stop switch: Stop all stops running turns, closes queued threads and blocks new ones until Resume; a factory/STOP file
// stops every Wizard that sees it and only deleting it lifts the stop. The header state keeps the reason while stopped. Events match the event schema.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { Brake, stopFileReason, stopThreads } from "../wizard/server/stop.ts";
import { Hub, type DeskEvent } from "../wizard/server/hub.ts";
import { event, type Who } from "../wizard/server/log.ts";
import { ThreadTools } from "../wizard/server/tools.ts";
import { readProject } from "../wizard/server/projects.ts";
import type { Sessions } from "../wizard/server/sessions.ts";
import { initial, reduce } from "../wizard/ui/state.ts";

const valid = new Ajv2020().compile(JSON.parse(readFileSync("factory/events.schema.json", "utf8")));

function setup() {
  const repo = mkdtempSync(join(tmpdir(), "brake-"));
  mkdirSync(join(repo, "factory"));
  const hub = new Hub(() => ({ type: "hello" }));
  const seen: DeskEvent[] = [];
  hub.attach((e) => void seen.push(e));
  const logged: { type: string; data: unknown; who?: Who }[] = [];
  let stops = 0;
  const brake = new Brake(repo, hub, async () => void stops++, (_s, type, data, who) => void logged.push({ type, data, who }));
  return { repo, hub, seen, logged, brake, stops: () => stops };
}

test("Stop all stops the threads and blocks new ones until a person resumes", async () => {
  const { seen, logged, brake, stops } = setup();
  assert.equal(brake.stopped(), undefined);
  await brake.stop("human");
  assert.equal(stops(), 1);
  assert.match(brake.stopped() ?? "", /Stop all/);
  assert.deepEqual(seen.at(-1)?.type, "factory.stopped");
  brake.resume();
  assert.equal(brake.stopped(), undefined);
  assert.deepEqual(logged.map((l) => [l.type, l.who?.actor]), [["factory.stopped", "human"], ["factory.resumed", "human"]]);
  for (const l of logged) assert.ok(valid(event("wizard", l.type, l.data, l.who)), l.type);
});

test("a factory/STOP file stops every Wizard, names its reason, and only deleting it lifts the stop", async () => {
  const { repo, seen, logged, brake, stops } = setup();
  assert.equal(stopFileReason(repo), undefined);
  writeFileSync(join(repo, "factory/STOP"), "Incident 42: agents off until the payment bug is fixed\n");
  brake.register(10);
  await new Promise((done) => setTimeout(done, 50));
  assert.equal(stops(), 1);
  assert.equal(logged[0].who?.actor, "config");
  assert.match(brake.stopped() ?? "", /Incident 42/);
  brake.resume();
  assert.match(String(seen.at(-1)?.data), /Not resumed: factory\/STOP/);
  rmSync(join(repo, "factory/STOP"));
  await new Promise((done) => setTimeout(done, 50));
  brake.dispose();
  assert.equal(brake.stopped(), undefined);
  assert.equal(seen.at(-1)?.type, "factory.resumed");
});

test("stopping threads closes queued ones, stops running ones and leaves idle ones", async () => {
  const done: string[] = [];
  let declined = false;
  const threads = {
    list: () => [{ id: "q", state: "queued" }, { id: "w", state: "working" }, { id: "a", state: "waiting" }, { id: "i", state: "idle" }],
    cancel: async (id: string) => void done.push(`cancel ${id}`),
    close: async (id: string) => void done.push(`close ${id}`),
  };
  await stopThreads(threads, { declineAll: () => (declined = true) });
  assert.deepEqual(done.sort(), ["cancel a", "cancel w", "close q"]);
  assert.ok(declined);
});

test("the lead cannot start a thread while the factory is stopped", async () => {
  const tools = new ThreadTools({} as Sessions, readProject(".", "factory"), async () => true, () => [], () => false, undefined, () => [], () => "factory/STOP is in the repo.");
  assert.match(await tools.call("start_thread", { title: "Fix it", task: "Fix the bug" }), /^not started: the factory is stopped, factory\/STOP/);
});

test("the header shows Stop all, and while stopped a banner with the reason and Resume", () => {
  const stopped = reduce(initial, { type: "factory.stopped", data: { reason: "factory/STOP is in the repo. Delete it to go on." } });
  assert.equal(stopped.stopped, "factory/STOP is in the repo. Delete it to go on.");
  assert.equal(reduce(stopped, { type: "factory.resumed", data: { reason: "" } }).stopped, undefined);
  assert.equal(reduce(initial, { type: "factory.stopped", data: {} }).stopped, "Stopped.");
});
