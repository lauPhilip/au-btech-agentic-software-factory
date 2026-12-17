// Unit tests for job issues (wizard/server/job-issues.ts): when a job wants an issue, that secrets are masked, that only one issue is open
// per job, the daily limits and the STOP file, the "works again" comment, and that a gh error is logged once.
// A new file because no existing test covers job issues; the config side is in triggers.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JobIssues, issueFile, issueText, mask, wanted, type JobOutcome } from "../wizard/server/job-issues.ts";
import type { Trigger } from "../wizard/server/triggers.ts";

const job = (name = "Stock", issue: Trigger["issue"] = { when: "failed", output: true }): Trigger => ({
  name,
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
  issue,
});
const fail = (fails = 1): JobOutcome => ({ ok: false, text: "db down", fails, paused: fails === 3 });
const ok: JobOutcome = { ok: true, text: "fine", fails: 0, paused: false };

function setup(open: { number: number; body: string }[] = []) {
  let now = Date.parse("2026-12-16T21:00:00Z");
  let stop: string | undefined;
  let next = 10;
  const calls: string[][] = [];
  const events: { type: string; data: Record<string, unknown> }[] = [];
  const gh = async (args: string[]) => {
    calls.push(args);
    if (args.some((a) => a.includes("labels=factory-job"))) return JSON.stringify(open);
    if (args.includes("POST") && args.includes("repos/{owner}/{repo}/issues")) {
      const body = args.find((a) => a.startsWith("body="))?.slice(5) ?? "";
      open.push({ number: next, body });
      return `${next++}\n`;
    }
    if (args.includes(".state")) return "open\n";
    return "";
  };
  const issues = new JobIssues({
    gh,
    stopped: () => stop,
    secrets: () => ["s3cret-value"],
    ...issueFile(mkdtempSync(join(tmpdir(), "job-issues-"))),
    now: () => new Date(now),
    log: (_s, type, data) => void events.push({ type, data: data as Record<string, unknown> }),
  });
  const made = () => calls.filter((c) => c.includes("repos/{owner}/{repo}/issues") && c.includes("POST"));
  return { issues, calls, events, made, hours: (h: number) => (now += h * 3_600_000), stop: (r?: string) => (stop = r) };
}

test("a job wants an issue when it pauses, fails or matches, as its setting says", () => {
  assert.equal(wanted(job("J", { when: "paused", output: true }), fail(2)), undefined);
  assert.equal(wanted(job("J", { when: "paused", output: true }), fail(3)), "paused after 3 fails in a row");
  assert.equal(wanted(job(), fail()), "failed");
  assert.equal(wanted(job(), ok), undefined);
  const low = job("J", { when: "match", match: "LOW", output: true });
  assert.equal(wanted(low, { ...ok, text: "A-100 LOW" }), "needs work");
  assert.equal(wanted(low, ok), undefined);
  assert.equal(wanted({ ...job(), issue: undefined }, fail()), undefined);
});

test("the issue text masks secrets and keys, cuts the result and can leave it out", () => {
  assert.equal(mask("key s3cret-value and ghp_abcdefghijklmnopqrstuvwxyz1234 token=abc123456", ["s3cret-value"]), "key *** and *** token=***");
  const at = new Date("2026-12-16T21:00:00Z");
  const { title, body } = issueText(job(), "failed", { ...fail(), text: "```s3cret-value" + "x".repeat(2000) }, at, ["s3cret-value"]);
  assert.equal(title, 'Job "Stock" failed');
  assert.match(body, /^<!-- factory-job: stock -->/);
  assert.match(body, /````text\n```\*\*\*x+\n````/);
  assert.equal(body.includes("s3cret-value"), false);
  assert.ok(body.length < 1_600);
  const hidden = issueText(job("Stock", { when: "failed", output: false }), "failed", fail(), at, []).body;
  assert.equal(hidden.includes("db down"), false);
  assert.match(issueText(job(), "paused after 3 fails in a row", fail(3), at, []).title, /^Job "Stock" paused$/);
});

test("one open issue per job: repeat fails open nothing more, and an issue already on GitHub is reused", async () => {
  const s = setup();
  await s.issues.after(job(), fail(1));
  await s.issues.after(job(), fail(2));
  s.hours(25);
  await s.issues.after(job(), fail(3));
  assert.equal(s.made().length, 1);
  assert.deepEqual(s.made()[0].slice(-4), ["-f", "labels[]=factory-job", "--jq", ".number"]);
  assert.deepEqual(
    s.events.map((e) => [e.type, e.data.issue, e.data.reason]),
    [
      ["job.issue", 10, undefined],
      ["job.issue_skipped", 10, "#10 is still open"],
    ],
  );
  const t = setup([{ number: 7, body: "<!-- factory-job: stock -->\nold" }]);
  await t.issues.after(job(), fail());
  await t.issues.after(job(), fail());
  assert.equal(t.made().length, 0);
  assert.deepEqual(
    t.events.map((e) => [e.type, e.data.reason]),
    [["job.issue_skipped", "#7 is still open"]],
  );
});

test("limits: one new issue per job a day, three a day in total, and none while stopped", async () => {
  const s = setup();
  s.stop("factory/STOP is in the repo. Delete it to go on.");
  await s.issues.after(job("A"), fail());
  s.stop(undefined);
  for (const name of ["A", "B", "C", "D"]) await s.issues.after(job(name), fail());
  await s.issues.after(job("A"), ok);
  await s.issues.after(job("A"), fail());
  assert.deepEqual(
    s.made().map((c) => c.find((a) => a.startsWith("title="))),
    ['title=Job "A" failed', 'title=Job "B" failed', 'title=Job "C" failed'],
  );
  assert.deepEqual(
    s.events.filter((e) => e.type === "job.issue_skipped").map((e) => [e.data.job, e.data.reason]),
    [
      ["A", "factory/STOP is in the repo. Delete it to go on."],
      ["D", "3 job issues a day"],
      ["A", "one new issue per job a day"],
    ],
  );
  s.hours(25);
  await s.issues.after(job("D"), fail());
  assert.equal(s.made().length, 4);
});

test("when the job works again, its open issue gets one comment and stays open; a gh error is logged once", async () => {
  const s = setup();
  await s.issues.after(job(), fail());
  await s.issues.after(job(), ok);
  await s.issues.after(job(), ok);
  const comments = s.calls.filter((c) => c.some((a) => a.endsWith("/comments")));
  assert.equal(comments.length, 1);
  assert.match(comments[0].join(" "), /issues\/10\/comments -f body=The job works again/);
  assert.equal(
    s.calls.some((c) => c.some((a) => /state=closed/.test(a))),
    false,
  );
  const broken = new JobIssues({
    gh: async () => Promise.reject(new Error("gh api failed: not signed in")),
    stopped: () => undefined,
    secrets: () => [],
    ...issueFile(mkdtempSync(join(tmpdir(), "job-issues-"))),
    now: () => new Date(),
    log: (_s, type, data) => void s.events.push({ type, data: data as Record<string, unknown> }),
  });
  await broken.after(job("B"), fail());
  await broken.after(job("B"), fail());
  assert.deepEqual(
    s.events.filter((e) => e.type === "job.issue_failed").map((e) => e.data.reason),
    ["gh api failed: not signed in"],
  );
});
