// Unit tests for issue triggers (wizard/server/triggers.ts): defaults, each setting, bad values with a clear message, schedule times,
// and the old night_shift block loading as the Night trigger. Also that readConfig reads triggers from factory/wizard.yaml, the Triggers
// page data (paused, today's count, trust stages, activity) and turning a trigger on or off in wizard.yaml with its comments kept.
// A new file because no existing test covers triggers. Tool jobs (on: every, then: tool) and their gate (job-gate.ts) are covered too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_NIGHT } from "../wizard/server/night.ts";
import { readTriggers } from "../wizard/server/triggers.ts";
import { jobGate, jobTarget } from "../wizard/server/job-gate.ts";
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

test("a tool job reads its minutes, tool and args, and refuses a half-made job", () => {
  const [job] = readTriggers([{ name: "Stock", on: "every", then: "tool", minutes: 15, tool: "erp/erp_stock_level", args: { item: "A-100" } }], DEFAULT_NIGHT);
  assert.deepEqual([job.on, job.then, job.minutes, job.tool, job.args], ["every", "tool", 15, "erp/erp_stock_level", { item: "A-100" }]);
  const [plain] = readTriggers([{ name: "Hourly", on: "every", then: "tool", tool: "erp/erp_ping" }], DEFAULT_NIGHT);
  assert.deepEqual([plain.minutes, plain.args], [60, {}]);
  const bad = (raw: object) => () => readTriggers([{ name: "J", ...raw }], DEFAULT_NIGHT);
  assert.throws(bad({ on: "every", then: "start", tool: "erp/x" }), /a tool job has on: every and then: tool/);
  assert.throws(bad({ on: "issue.opened", then: "tool", tool: "erp/x" }), /a tool job has on: every and then: tool/);
  assert.throws(bad({ on: "every", then: "tool", tool: "erp/x", minutes: 2 }), /minutes is 5 or more/);
  assert.throws(bad({ on: "every", then: "tool", tool: "erp" }), /tool is <connector>\/<tool>/);
  assert.throws(bad({ on: "every", then: "tool", tool: "erp/x", args: ["A"] }), /args is a map of inputs/);
});

test("a tool job reads when it opens an issue, and refuses a bad issue setting", () => {
  const job = (raw: object) => readTriggers([{ name: "J", on: "every", then: "tool", tool: "erp/x", ...raw }], DEFAULT_NIGHT)[0].issue;
  assert.equal(job({}), undefined);
  assert.equal(job({ issue: "off" }), undefined);
  assert.deepEqual(job({ issue: "paused" }), { when: "paused", output: true });
  assert.deepEqual(job({ issue: "failed", issue_label: "factory", issue_output: false }), { when: "failed", output: false, label: "factory" });
  assert.deepEqual(job({ issue: "match", issue_match: "LOW|OUT" }), { when: "match", output: true, match: "LOW|OUT" });
  const bad = (raw: object) => () => job(raw);
  assert.throws(bad({ issue: "always" }), /issue is one of paused, failed, match/);
  assert.throws(bad({ issue: "match" }), /issue: match needs issue_match/);
  assert.throws(bad({ issue: "match", issue_match: "(" }), /issue_match is not a valid pattern/);
  assert.throws(bad({ issue: "paused", issue_label: "a\nb" }), /issue_label is a short label name/);
});

test("the job gate runs read tools, write tools only in an auto zone, and never irreversible, deny, unknown or closed", () => {
  const repo = mkdtempSync(join(tmpdir(), "jobs-"));
  mkdirSync(join(repo, "integrations/erp"), { recursive: true });
  const tools = "tools: { read: [erp_stock], write: [erp_note], irreversible: [erp_book], deny: [erp_raw] }";
  writeFileSync(join(repo, "integrations/erp/connector.yaml"), `name: erp\nrun: { command: factory, args: [] }\n${tools}\n`);
  const zone = (mode: string, closed = false) => ({ zones: [{ name: "integrations", paths: ["integrations/**"], mode, closed }] }) as never;
  const gate = (tool: string, map = zone("manual")) => {
    const target = jobTarget(repo, tool, map);
    return typeof target === "string" ? target : jobGate(target);
  };
  assert.equal(gate("erp/erp_stock"), undefined);
  assert.equal(gate("erp/erp_note"), "write tool, zone integrations is manual");
  assert.equal(gate("erp/erp_note", zone("auto")), undefined);
  assert.equal(gate("erp/erp_book", zone("auto")), "irreversible tools never run in a job");
  assert.equal(gate("erp/erp_raw", zone("auto")), "deny tools never run in a job");
  assert.equal(gate("erp/erp_other"), "erp_other is not in erp's connector.yaml");
  assert.equal(gate("erp/erp_stock", zone("auto", true)), "zone integrations is closed");
  assert.equal(gate("crm/crm_list"), 'no connector module "crm"');
  assert.equal(gate("erp/erp_note", {}), "write tool, zone default is manual");
});

test("a tool job row shows its runs today, its last run and a pause; job events join the activity", () => {
  const ev = (type: string, data: Record<string, unknown>, at: string) => ({ schema: 1, at, session: "jobs", type, actor: "wizard", data }) as FactoryEvent;
  const events = [
    ev("job.ran", { job: "Stock", tool: "erp/erp_stock", ms: 120 }, "2029-12-31T10:00:00Z"),
    ev("job.ran", { job: "Stock", tool: "erp/erp_stock", ms: 80 }, "2030-01-01T10:00:00Z"),
    ev("job.failed", { job: "Stock", tool: "erp/erp_stock", reason: "db down" }, "2030-01-01T11:00:00Z"),
    ev("job.refused", { job: "Note", tool: "erp/erp_note", reason: "write tool, zone integrations is manual" }, "2030-01-01T11:30:00Z"),
  ];
  const jobs = readTriggers(
    [
      { name: "Stock", on: "every", then: "tool", tool: "erp/erp_stock" },
      { name: "Note", on: "every", then: "tool", tool: "erp/erp_note" },
    ],
    DEFAULT_NIGHT,
  );
  const view = triggersView(jobs, events, {}, new Date("2030-01-01T12:00:00Z"), (name) => name === "Stock");
  assert.deepEqual(
    view.triggers.filter((t) => t.then === "tool").map((t) => [t.name, t.today, t.paused, t.last]),
    [
      ["Stock", 2, "3 fails in a row", "Stock: failed: db down"],
      ["Note", 0, undefined, "Note: refused: write tool, zone integrations is manual"],
    ],
  );
  assert.equal(view.activity.at(-1)?.text, "Stock: ran erp/erp_stock in 120 ms");
});
