// Unit tests for tool jobs (wizard/server/jobs.ts): when a job is due, that a refused run never calls the tool, that a run is logged and
// saved, that three fails in a row pause a job until a person's run works, that each outcome goes to `after`, and callTool against a real script connector.
// A new file because no existing test covers tool jobs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stringify } from "yaml";
import { JobRunner, callTool, saveJob, type JobDeps, type JobResult } from "../wizard/server/jobs.ts";
import type { JobTarget } from "../wizard/server/job-gate.ts";
import type { Trigger } from "../wizard/server/triggers.ts";
import { CLI } from "./cli-repo.ts";

const job: Trigger = {
  name: "Stock",
  enabled: true,
  on: "every",
  from: "write",
  label: "factory",
  then: "tool",
  maxADay: 5,
  stopAt: "review",
  reviewRounds: 3,
  minutes: 10,
  tool: "erp/erp_stock",
  args: { item: "A-1" },
};
const target = (cls: JobTarget["cls"], mode: "manual" | "auto" = "manual"): JobTarget => ({
  connector: { name: "erp" } as never,
  tool: "erp_stock",
  cls,
  zone: "integrations",
  mode,
  closed: false,
});

function runner(result: JobResult | (() => JobResult), cls: JobTarget["cls"] = "read", jobs: Trigger[] = [job]) {
  let now = 0;
  const events: { type: string; data: Record<string, unknown>; actor?: string }[] = [];
  const calls: unknown[] = [];
  const saved: Record<string, unknown>[] = [];
  const outcomes: unknown[][] = [];
  const deps: JobDeps = {
    triggers: () => jobs,
    target: () => target(cls),
    call: async (_t, args) => (calls.push(args), typeof result === "function" ? result() : result),
    save: (_name, record) => void saved.push(record as Record<string, unknown>),
    log: (_s, type, data, who) => void events.push({ type, data: data as Record<string, unknown>, actor: who?.actor }),
    after: async (j, o) => void outcomes.push([j.name, o.ok, o.fails, o.paused]),
  };
  const run = new JobRunner(deps, () => now);
  return { run, events, calls, saved, outcomes, at: (minutes: number) => (now = minutes * 60_000) };
}

test("a job runs on the first look, then again only after its minutes", async () => {
  const r = runner({ text: '{"on_hand":42}', isError: false });
  await r.run.tick();
  r.at(9);
  await r.run.tick();
  assert.equal(r.calls.length, 1);
  r.at(10);
  await r.run.tick();
  assert.deepEqual(r.calls, [{ item: "A-1" }, { item: "A-1" }]);
  assert.deepEqual(
    r.events.map((e) => [e.type, e.data.job, e.data.class, e.data.ok, e.actor]),
    [
      ["job.ran", "Stock", "read", true, "wizard"],
      ["job.ran", "Stock", "read", true, "wizard"],
    ],
  );
  assert.equal(r.saved[0].text, '{"on_hand":42}');
});

test("a refused job never calls the tool; jobs that are off or not tool jobs never run", async () => {
  const r = runner({ text: "x", isError: false }, "write", [
    job,
    { ...job, name: "Off", enabled: false },
    { ...job, name: "Issues", on: "issue.opened", then: "start" },
  ]);
  await r.run.tick();
  assert.deepEqual(r.calls, []);
  assert.deepEqual(
    r.events.map((e) => [e.type, e.data.job, e.data.reason]),
    [["job.refused", "Stock", "write tool, zone integrations is manual"]],
  );
});

test("three fails in a row pause a job; a person's run that works starts it again; each outcome goes to after", async () => {
  let ok = false;
  const r = runner(() => ({ text: ok ? "fine" : "db down", isError: !ok }));
  for (let i = 0; i < 4; i++) {
    r.at(i * 10);
    await r.run.tick();
  }
  assert.equal(r.calls.length, 3);
  assert.equal(r.run.paused("Stock"), true);
  assert.deepEqual(r.events.at(-1)?.type, "job.paused");
  ok = true;
  await r.run.runNow("Stock");
  assert.equal(r.run.paused("Stock"), false);
  assert.deepEqual([r.events.at(-1)?.type, r.events.at(-1)?.actor], ["job.ran", "human"]);
  assert.deepEqual(r.outcomes, [
    ["Stock", false, 1, false],
    ["Stock", false, 2, false],
    ["Stock", false, 3, true],
    ["Stock", true, 0, false],
  ]);
  await assert.rejects(r.run.runNow("Nope"), /no tool job named "Nope"/);
});

test("callTool starts a script connector, calls its tool once and saveJob keeps the result", async () => {
  const repo = mkdtempSync(join(tmpdir(), "jobs-"));
  mkdirSync(join(repo, "integrations/erp"), { recursive: true });
  writeFileSync(join(repo, "integrations/scripts.schema.json"), readFileSync("integrations/scripts.schema.json"));
  const echo = [process.execPath, "-e", "console.log(JSON.stringify({ item: process.argv[1] }))", "--", "{item}"];
  writeFileSync(
    join(repo, "integrations/erp/tools.yaml"),
    stringify({
      tools: [{ name: "erp_stock", description: "Stock", run: echo, inputs: { item: { type: "string", description: "Item", pattern: "[A-Z0-9-]+" } } }],
    }),
  );
  writeFileSync(join(repo, "integrations/erp/connector.yaml"), "name: erp\n");
  const server = { name: "erp", command: process.execPath, args: [CLI, "integrations", "serve", "erp"], env: [] };
  assert.deepEqual(await callTool(server, "erp_stock", { item: "A-1" }, repo), { text: '{"item":"A-1"}\n', isError: false });
  assert.equal((await callTool(server, "erp_stock", { item: "a b" }, repo)).isError, true);
  saveJob(repo)("Stock check", { ok: true });
  assert.deepEqual(JSON.parse(readFileSync(join(repo, ".factory/jobs/stock-check.json"), "utf8")), { ok: true });
});
