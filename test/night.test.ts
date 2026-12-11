// Unit tests for the night shift (wizard/server/night.ts): its config, the time window over midnight, which ready issues it may take,
// and a whole night with fake deps: threads start, permission questions are parked, a finished thread gets checks and Verify, and at
// the end turns are cancelled and the PC may sleep. Also the morning report read back from the log. A new file because no existing test
// covers the night shift.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { FactoryEvent } from "../src/events/history.ts";
import { inWindow, morningReport, NightShift, nightPrompt, pickIssues, readNight, type NightDeps } from "../wizard/server/night.ts";

const at = (h: number, m = 0) => new Date(2030, 0, 1, h, m);
const classified = (issue: number, zones: string[], verdict = "ready"): FactoryEvent =>
  ({ schema: 1, at: "2030-01-01T10:00:00Z", session: "classify", type: "issue.classified", actor: "agent", data: { issue, verdict, zones } });
const issue = (number: number, label = "factory") => ({ number, title: `Issue ${number}`, labels: [{ name: label }] });
const LEVELS = { docs: 3, app: 2, billing: 1 };

test("the night shift is off by default, needs real times, and never goes below level 2", () => {
  assert.deepEqual(readNight(undefined), { enabled: false, start: "22:00", end: "06:00", maxIssues: 3, minLevel: 2 });
  assert.throws(() => readNight({ enabled: true, start: "10pm" }), /times like 22:00/);
  assert.equal(readNight({ min_level: 1 }).minLevel, 2);
  assert.equal(readNight({ enabled: true, max_issues: 5, min_level: 3 }).maxIssues, 5);
});

test("the window can run past midnight", () => {
  assert.ok(inWindow(at(23), "22:00", "06:00"));
  assert.ok(inWindow(at(5, 59), "22:00", "06:00"));
  assert.ok(!inWindow(at(6), "22:00", "06:00"));
  assert.ok(!inWindow(at(12), "22:00", "06:00"));
  assert.ok(inWindow(at(1), "00:00", "23:59"));
});

test("only ready issues whose zones are all at the minimum level, up to the nightly limit", () => {
  const events = [classified(1, ["docs"]), classified(2, ["app", "billing"]), classified(3, []), classified(4, ["app"]), classified(5, ["docs"]), classified(6, ["app"], "needs-info")];
  const deps = { events: () => events, levels: () => LEVELS, readyLabel: "factory" };
  const { picked, skipped } = pickIssues([issue(1), issue(2), issue(3), issue(4), issue(5), issue(6), issue(7, "bug")], deps, readNight({ max_issues: 2 }));
  assert.deepEqual(picked.map((i) => i.number), [1, 4]);
  assert.deepEqual(skipped, [
    { issue: 2, reason: "zone billing is at level 1, below 2" },
    { issue: 3, reason: "Classify named no zones" },
    { issue: 5, reason: "limit of 2 a night" },
    { issue: 6, reason: "Classify named no zones" },
  ]);
  assert.match(nightPrompt(issue(1)), /^Work on issue #1: Issue 1\n\nThis is a night shift run/);
});

test("a night starts threads, parks questions, checks and verifies finished work, then stops at the end time", async () => {
  let now = at(21, 59);
  const calls: string[] = [];
  const logged: [string, string][] = [];
  const deps: NightDeps = {
    issues: async () => [issue(1), issue(4)],
    events: () => [classified(1, ["docs"]), classified(4, ["app"])],
    levels: () => LEVELS,
    readyLabel: "factory",
    start: async (prompt) => (calls.push(`start ${prompt.split("\n")[0]}`), `t${calls.length}`),
    answer: (s, r) => void calls.push(`answer ${s} ${r}`),
    check: async (s) => (calls.push(`check ${s}`), { ok: true }),
    verify: async (s) => (calls.push(`verify ${s}`), "v"),
    cancel: async (s) => void calls.push(`cancel ${s}`),
    keepAwake: () => (calls.push("awake"), () => void calls.push("sleep")),
    log: (session, type) => void logged.push([session, type]),
  };
  const night = new NightShift(readNight({ enabled: true }), deps, () => now);
  assert.equal(night.busy(), false);
  await night.tick();
  assert.deepEqual(calls, []);
  assert.equal(night.busy(), true, "ready issues wait for tonight, so idle sign-out waits too");
  now = at(22, 1);
  await night.tick();
  await night.tick();
  assert.deepEqual(calls, ["awake", "start Work on issue #1: Issue 1", "start Work on issue #4: Issue 4"]);
  night.onEvent({ type: "permission.request", session: "t2", data: { id: "p1", toolCall: { title: "npm test" } } });
  night.onEvent({ type: "permission.request", session: "someone-else", data: { id: "p2" } });
  night.onEvent({ type: "thread.state", session: "t2", data: { state: "idle" } });
  night.onEvent({ type: "thread.state", session: "t2", data: { state: "idle" } });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(calls.slice(3), ["answer t2 p1", "check t2", "verify t2"]);
  now = at(6, 0);
  await night.tick();
  assert.deepEqual(calls.slice(6), ["cancel t2", "cancel t3", "sleep"]);
  assert.equal(night.busy(), false);
  assert.deepEqual(logged.map(([, type]) => type), ["night.started", "permission.parked", "night.finished"]);
});

test("the morning report reads the last night back from the log", () => {
  const ev = (session: string, minute: number, type: string, data: unknown): FactoryEvent => ({ schema: 1, at: new Date(Date.UTC(2030, 0, 1, 22, minute)).toISOString(), session, type, actor: "wizard", data });
  assert.equal(morningReport([]), undefined);
  const report = morningReport([
    ev("night", 0, "night.started", { issues: [1], skipped: [{ issue: 2, reason: "zone billing is at level 1, below 2" }] }),
    ev("t1", 1, "session.started", { prompt: nightPrompt(issue(1)) }),
    ev("day", 1, "session.started", { prompt: "Work on issue #9: by hand" }),
    ev("t1", 2, "permission.parked", { id: "p", title: "Run npm test" }),
    ev("t1", 3, "agent.usage", { seconds: 120, tokens: { total: 5000 } }),
    ev("t1", 4, "checks", { ok: true, commit: "abcdef1234" }),
    ev("t1", 5, "verify.verdict", { verdict: "verified" }),
    ev("t1", 6, "thread.state", { state: "idle" }),
  ])!;
  assert.equal(report.finished, false);
  assert.deepEqual(report.skipped, [{ issue: 2, reason: "zone billing is at level 1, below 2" }]);
  assert.deepEqual(report.threads, [{ session: "t1", issue: 1, state: "idle", checks: { ok: true, commit: "abcdef1234" }, verdict: "verified", tokens: 5000, minutes: 2, parked: ["Run npm test"] }]);
});

test("a night shift that is off, or has nothing ready, never holds idle sign-out", async () => {
  const deps = { issues: async () => [issue(1, "bug")], events: () => [], levels: () => LEVELS, readyLabel: "factory" } as unknown as NightDeps;
  const off = new NightShift(readNight({}), deps, () => at(18));
  await off.tick();
  assert.equal(off.busy(), false);
  const nothing = new NightShift(readNight({ enabled: true }), deps, () => at(18));
  await nothing.tick();
  assert.equal(nothing.busy(), false);
});
