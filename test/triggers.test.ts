// Unit tests for issue triggers (wizard/server/triggers.ts): defaults, each setting, bad values with a clear message, schedule times,
// and the old night_shift block loading as the Night trigger. Also that readConfig reads triggers from factory/wizard.yaml, the Triggers
// page data (paused, today's count, trust stages, activity) and turning a trigger on or off in wizard.yaml with its comments kept.
// A new file because no existing test covers triggers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_NIGHT } from "../wizard/server/night.ts";
import { readTriggers } from "../wizard/server/triggers.ts";
import { readConfig } from "../wizard/server/config.ts";
import { toggleTrigger, triggersView } from "../wizard/server/triggers-view.ts";
import type { FactoryEvent } from "../src/events/history.ts";

test("no triggers gives only the Night trigger, off like the night shift", () => {
  assert.deepEqual(readTriggers(undefined, DEFAULT_NIGHT), [
    {
      name: "Night",
      enabled: false,
      on: "schedule",
      from: "write",
      label: "factory",
      then: "start",
      maxADay: 3,
      stopAt: "verify",
      reviewRounds: 3,
      start: "22:00",
      end: "06:00",
    },
  ]);
  const on = readTriggers(undefined, { enabled: true, start: "23:00", end: "05:00", maxIssues: 2 })[0];
  assert.deepEqual([on.enabled, on.start, on.end, on.maxADay], [true, "23:00", "05:00", 2]);
});

test("a trigger fills in safe defaults", () => {
  const [t] = readTriggers([{ name: "Team issues" }], DEFAULT_NIGHT);
  assert.deepEqual(t, {
    name: "Team issues",
    enabled: true,
    on: "issue.opened",
    from: "write",
    label: "factory",
    then: "start",
    maxADay: 5,
    stopAt: "review",
    reviewRounds: 3,
  });
});

test("every setting is read", () => {
  const [t] = readTriggers(
    [
      {
        name: "Labelled",
        enabled: false,
        on: "issue.labeled",
        from: "label",
        label: "agent",
        then: "classify",
        max_a_day: 2,
        stop_at: "verify",
        review_rounds: 1,
      },
    ],
    DEFAULT_NIGHT,
  );
  assert.deepEqual(t, {
    name: "Labelled",
    enabled: false,
    on: "issue.labeled",
    from: "label",
    label: "agent",
    then: "classify",
    maxADay: 2,
    stopAt: "verify",
    reviewRounds: 1,
  });
});

test("bad values name the trigger and the allowed values", () => {
  assert.throws(() => readTriggers({ name: "x" }, DEFAULT_NIGHT), /is a list/);
  assert.throws(() => readTriggers([{ name: "A", on: "push" }], DEFAULT_NIGHT), /trigger "A": on is one of issue.opened, issue.labeled, schedule/);
  assert.throws(() => readTriggers([{ name: "A", from: "anyone" }], DEFAULT_NIGHT), /from is one of write, triage, label/);
  assert.throws(() => readTriggers([{ name: "A", max_a_day: 0 }], DEFAULT_NIGHT), /max_a_day is a whole number/);
  assert.throws(() => readTriggers([{ name: "A", review_rounds: 2.5 }], DEFAULT_NIGHT), /review_rounds is a whole number/);
  assert.throws(() => readTriggers([{ name: "A" }, { name: "A" }], DEFAULT_NIGHT), /two triggers are named "A"/);
  assert.equal(readTriggers([{}, {}], DEFAULT_NIGHT)[1].name, "Trigger 2");
});

test("a schedule trigger needs real times and replaces the Night fallback", () => {
  const list = readTriggers([{ name: "Late", on: "schedule", start: "21:30" }], { ...DEFAULT_NIGHT, enabled: true });
  assert.deepEqual(
    list.map((t) => [t.name, t.start, t.end]),
    [["Late", "21:30", "06:00"]],
  );
  assert.throws(() => readTriggers([{ name: "Late", on: "schedule", end: "6am" }], DEFAULT_NIGHT), /times like 22:00/);
});

test("readConfig reads triggers from factory/wizard.yaml", () => {
  const repo = mkdtempSync(join(tmpdir(), "triggers-"));
  mkdirSync(join(repo, "factory"));
  writeFileSync(join(repo, "factory/wizard.yaml"), "triggers:\n  - name: Team issues\n    max_a_day: 4\nnight_shift:\n  enabled: true\n");
  const names = readConfig(repo).triggers?.map((t) => `${t.name}:${t.enabled}:${t.maxADay}`);
  assert.deepEqual(names, ["Team issues:true:4", "Night:true:3"]);
});

test("the Triggers page shows pause, today's count, trust stages and the latest activity", () => {
  const ev = (type: string, data: Record<string, unknown>, at: string, session = "triggers") =>
    ({ schema: 1, at, session, type, actor: "wizard", data }) as FactoryEvent;
  const events = [
    ...Array.from({ length: 10 }, (_, i) => ev("verify.verdict", { verdict: i < 9 ? "verified" : "not verified" }, `2030-01-01T08:0${i}:00Z`, `old${i}`)),
    ev("trigger.fired", { trigger: "Team", issue: 7, via: "mia has write access", outcome: "started", session: "t7" }, "2030-01-01T10:00:00Z"),
    ev("trigger.skipped", { trigger: "Team", issue: 8, reason: "eve has no write access" }, "2030-01-01T10:01:00Z"),
    ev("review.done", { rounds: 3, human: true, reason: "3 review rounds and still 1 major or blocker finding(s)" }, "2030-01-01T10:02:00Z", "t7"),
  ];
  const triggers = readTriggers([{ name: "Team" }], DEFAULT_NIGHT);
  const view = triggersView(triggers, events, { docs: "auto", billing: "manual" }, new Date("2030-01-01T12:00:00Z"));
  assert.deepEqual(
    view.triggers.map((t) => [t.name, t.today, t.paused]),
    [
      ["Team", 1, undefined],
      ["Night", 0, undefined],
    ],
  );
  assert.deepEqual(view.stages, [
    { zone: "docs", mode: "auto", stage: "factory" },
    { zone: "billing", mode: "manual", stage: "high" },
  ]);
  assert.equal(view.verified, "9 of the last 10 threads");
  assert.deepEqual(
    view.activity.map((a) => a.text),
    [
      "review stopped after 3 round(s): 3 review rounds and still 1 major or blocker finding(s)",
      "#8 skipped: eve has no write access",
      "#7 started (mia has write access)",
    ],
  );
});

test("turning a trigger on or off edits wizard.yaml and keeps its comments", () => {
  const repo = mkdtempSync(join(tmpdir(), "toggle-"));
  mkdirSync(join(repo, "factory"));
  const file = join(repo, "factory/wizard.yaml");
  writeFileSync(file, "# keep me\ntriggers:\n  - name: Team # mine\n    max_a_day: 4\n");
  toggleTrigger(repo, "Team", false);
  toggleTrigger(repo, "Night", true);
  const text = readFileSync(file, "utf8");
  assert.match(text, /^# keep me/);
  assert.match(text, /name: Team # mine/);
  assert.deepEqual(
    readConfig(repo).triggers?.map((t) => `${t.name}:${t.enabled}`),
    ["Team:false", "Night:true"],
  );
  assert.throws(() => toggleTrigger(repo, "Ghost", true), /no trigger named "Ghost"/);
});
