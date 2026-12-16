// Tests for src/metrics/compute.ts: measures from Wizard events (proposal approvals, failed checks, time per state, tokens and time per
// thread and per zone) and from git (reverts, rules with a check, autonomy advice per zone), and the Wizard's Numbers tab that shows them. Also lessons from
// src/metrics/lessons.ts: the same mistake in several threads, and decision latency from src/metrics/latency.ts. A new file because
// test/checks.test.ts is near the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FactoryEvent } from "../src/events/history.ts";
import { computeMetrics, formatMetrics, revertRate, rulesWithChecks, timeInStates, zoneCosts } from "../src/metrics/compute.ts";
import { agentPulls, approvalsFrom, autonomyAdvice } from "../src/metrics/advice.ts";
import { findLessons, formatLessons, newLessons, ruleDraft } from "../src/metrics/lessons.ts";
import { decisionWaits, duration, handoffsPerThread, latencyMeasures, median } from "../src/metrics/latency.ts";
import { Hub, type DeskEvent } from "../wizard/server/hub.ts";
import { registerNumbers } from "../wizard/server/numbers.ts";
import { initial, reduce } from "../wizard/ui/state.ts";

const at = (minute: number) => new Date(Date.UTC(2030, 0, 1, 0, minute)).toISOString();
const ev = (session: string, minute: number, type: string, data: unknown = {}, zone?: string): FactoryEvent => ({
  schema: 1,
  at: at(minute),
  session,
  type,
  actor: "wizard",
  ...(zone ? { zone } : {}),
  data,
});

const EVENTS: FactoryEvent[] = [
  ev("a", 0, "session.started"),
  ev("a", 0, "thread.state", { state: "working" }),
  ev("a", 2, "thread.state", { state: "waiting" }),
  ev("a", 2, "permission.request", {}, "docs"),
  ev("a", 5, "thread.state", { state: "working" }),
  ev("a", 6, "agent.usage", { seconds: 300, tokens: { total: 3000 } }),
  ev("a", 6, "checks", { ok: false }),
  ev("a", 6, "thread.state", { state: "blocked" }),
  ev("a", 10, "thread.state", { state: "idle" }),
  ev("a", 10, "proposal.decision", { status: "approved" }),
  ev("b", 1, "thread.queued"),
  ev("b", 3, "thread.dequeued", { seconds: 120 }),
  ev("b", 3, "session.started"),
  ev("b", 4, "permission.auto", {}, "wizard"),
  ev("b", 4, "permission.auto", {}, "docs"),
  ev("b", 9, "agent.usage", { seconds: 60 }),
  ev("b", 9, "checks", { ok: true }),
  ev("b", 9, "proposal.decision", { status: "rejected" }),
];

test("time per state comes from thread.state changes, plus queue waits", () => {
  assert.deepEqual(timeInStates(EVENTS), { working: 180, waiting: 180, blocked: 240, queued: 120 });
});

test("cost per zone adds up the threads that touched each zone", () => {
  assert.deepEqual(zoneCosts(EVENTS), [
    { zone: "docs", threads: 2, tokens: 3000, minutes: 6 },
    { zone: "wizard", threads: 1, tokens: 0, minutes: 1 },
  ]);
});

test("reverts and rules with checks come from the repo", () => {
  const repo = mkdtempSync(join(tmpdir(), "metrics-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "start");
  for (const n of [1, 2]) {
    git("switch", "-q", "-c", `b${n}`, "main");
    git("commit", "-q", "--allow-empty", "-m", `(add): change ${n}`);
    git("switch", "-q", "main");
    git("merge", "-q", "--no-ff", `b${n}`, "-m", `Merge pull request #${n} from x/b${n}`);
  }
  git("commit", "-q", "--allow-empty", "-m", 'Revert "(add): change 2"', "-m", "This reverts commit 0123456789abcdef.");
  mkdirSync(join(repo, "rules"));
  writeFileSync(join(repo, "rules/a.md"), "| Rule | Enforced by |\n| --- | --- |\n| One | `factory check x` |\n| Two | Review |\n| Three | ESLint |\n");
  assert.deepEqual(revertRate(repo), { name: "Revert rate", value: "50%", detail: "1 reverts, 2 merged pull requests (git)" });
  assert.equal(rulesWithChecks(repo).value, "67%");

  const m = computeMetrics(EVENTS, repo);
  const value = (name: string) => m.measures.find((x) => x.name === name)?.value;
  assert.equal(m.threads, 2);
  assert.equal(value("Proposal approval rate"), "50%");
  assert.equal(value("Check failure rate"), "50%");
  assert.equal(value("Waiting for a person"), "3 min");
  assert.equal(value("Tokens per thread"), "1500");
  assert.equal(value("Agent time per thread"), "3 min");
  assert.equal(value("Lead time"), "needs GitHub");
  const text = formatMetrics(m);
  assert.match(text, /^Factory metrics from 2 Wizard threads/);
  assert.match(text, /docs\s+2\s+threads\s+3000 tokens\s+6 min/);
  assert.equal(computeMetrics([], repo).measures[0].value, "no data");
});

test("autonomy advice counts merged agent PRs per zone, sends an auto zone back to manual after a revert, and switches to auto only with GitHub approval", () => {
  const repo = mkdtempSync(join(tmpdir(), "advice-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  const yaml =
    "version: 1\nzones:\n  - { name: docs, paths: ['**/*.md'], mode: manual, gates: [ci] }\n  - { name: code, paths: ['src/**'], mode: auto, gates: [ci] }\n";
  let mark = 0;
  let at = 1_700_000_000;
  const blob = (text: string) => `data ${Buffer.byteLength(text)}\n${text}`;
  const commit = (ref: string, message: string, lines: string[]) =>
    `commit ${ref}\nmark :${++mark}\ncommitter t <t@t> ${at++} +0000\n${blob(message)}\n${lines.join("\n")}\n`;
  let stream = commit("refs/heads/main", "start", [`M 100644 inline factory/autonomy.yaml\n${blob(yaml)}`]);
  let main = mark;
  const merge = (n: number, branch: string, file: string) => {
    const change = `M 100644 inline ${file}\n${blob(`${n}\n`)}`;
    stream += commit(`refs/heads/${branch}`, `(add): change ${n}`, [`from :${main}`, change]);
    const side = mark;
    stream += commit("refs/heads/main", `Merge pull request #${n} from x/${branch}`, [`from :${main}`, `merge :${side}`, change]);
    main = mark;
  };
  for (let n = 1; n <= 20; n++) merge(n, `wizard/d${n}`, `d${n}.md`);
  merge(21, "person/s1", "s1.md");
  merge(22, "wizard/c1", "src/a.ts");
  execFileSync("git", ["-C", repo, "fast-import", "--quiet"], { input: stream });
  const bad = git("rev-parse", "wizard/c1");
  execFileSync("git", ["-C", repo, "fast-import", "--quiet"], {
    input: commit("refs/heads/main", `Revert "(add): change 22"\n\nThis reverts commit ${bad}.\n`, ["from refs/heads/main^0", "D src/a.ts"]),
  });
  git("reset", "-q", "--hard", "main");
  assert.deepEqual(
    agentPulls(repo)
      .map((p) => p.pr)
      .sort((a, b) => a - b),
    [...Array.from({ length: 20 }, (_, i) => i + 1), 22],
  );
  const local = autonomyAdvice(repo);
  assert.deepEqual(
    local.map((a) => [a.zone, a.merged, a.reverted, a.approval, a.advice]),
    [
      ["docs", 20, 0, "needs GitHub", "keep"],
      ["code", 1, 1, "needs GitHub", "back to manual"],
    ],
  );
  const approvals = approvalsFrom(
    (path) => (path.startsWith("pulls/3/") ? [{ state: "CHANGES_REQUESTED" }] : [{ state: "APPROVED" }]),
    agentPulls(repo).map((p) => p.pr),
  );
  assert.deepEqual(
    autonomyAdvice(repo, approvals).map((a) => [a.approval, a.advice]),
    [
      ["95%", "switch to auto"],
      ["100%", "back to manual"],
    ],
  );
  assert.match(formatMetrics(computeMetrics([], repo, approvals)), /docs\s+manual\s+switch to auto\s+20 agent PRs, 0 reverted, approval 95%: .*switch to auto/);
});

test("the Wizard answers metrics.get with the numbers, and the UI keeps them", () => {
  const repo = mkdtempSync(join(tmpdir(), "numbers-"));
  execFileSync("git", ["-C", repo, "init", "-q"]);
  execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "start"]);
  mkdirSync(join(repo, ".factory/wizard"), { recursive: true });
  writeFileSync(
    join(repo, ".factory/wizard/a.jsonl"),
    EVENTS.filter((e) => e.session === "a")
      .map((e) => JSON.stringify(e))
      .join("\n"),
  );
  const recent = new Date().toISOString();
  for (const s of ["l1", "l2", "l3"]) writeFileSync(join(repo, `.factory/wizard/${s}.jsonl`), JSON.stringify({ ...lint(s, 0, "error: same"), at: recent }));
  const hub = new Hub(() => ({ type: "hello" }));
  const logged: string[] = [];
  registerNumbers(hub, repo, (_s, type) => void logged.push(type));
  const got: DeskEvent[] = [];
  hub.attach((e) => void got.push(e)).receive({ type: "metrics.get" });
  const answer = got.find((e) => e.type === "metrics");
  assert.equal((answer?.data as { threads: number }).threads, 1);
  const state = reduce(initial, answer as DeskEvent);
  assert.equal(state.metrics?.measures.find((x) => x.name === "Check failure rate")?.value, "100%");
  assert.deepEqual([state.metrics?.lessons?.map((l) => l.threads.length), logged], [[3], ["lesson.suggested"]]);
});

const lint = (session: string, minute: number, line: string) =>
  ev(session, minute, "checks", {
    ok: false,
    results: [
      { name: "lint", ok: false, details: ["> eslint .", line] },
      { name: "tests", ok: true, details: [] },
    ],
  });

test("the same mistake in 3 threads is a lesson; fewer threads, old events and passing checks are not", () => {
  const now = new Date(at(60));
  const events = [
    lint("a", 1, "src/a.ts:12:5  error  'x' is defined but never used  no-unused-vars"),
    lint("a", 2, "src/a.ts:14:1  error  'y' is defined but never used  no-unused-vars"),
    lint("b", 3, "src/b.ts:3:9  error  'z' is defined but never used  no-unused-vars"),
    lint("c", 4, "lib/c.ts:40:2  error  'w' is defined but never used  no-unused-vars"),
    lint("d", 5, "src/d.ts:1:1  error  Missing return type  explicit-function-return-type"),
    ev("a", 6, "verify.verdict", { verdict: "not verified" }),
    ev("b", 6, "verify.verdict", { verdict: "verified" }),
  ];
  const lessons = findLessons(events, { now });
  assert.equal(lessons.length, 1);
  assert.deepEqual(lessons[0].threads, ["a", "b", "c"]);
  assert.equal(lessons[0].detail, "<file> error … is defined but never used no-unused-vars");
  assert.match(lessons[0].suggestion, /AGENTS\.md or rules\//);
  assert.match(formatLessons(lessons, 14), /^# Lessons from the last 14 days\n\n## Check "lint" failed in 3 threads\n\n- Mistake: `<file> error … is defined/);
  assert.deepEqual(findLessons(events, { now: new Date(Date.parse(at(60)) + 15 * 86_400_000) }), []);
  assert.equal(
    findLessons(events, { now, min: 1 }).some((l) => l.key === "verify:not verified"),
    true,
  );
  const logged = ev("factory", 7, "lesson.suggested", { key: lessons[0].key });
  assert.deepEqual(newLessons(lessons, [...events, logged]), []);
});

test("a review finding is a lesson when it repeats across pull requests or in two files of one, and gets a rule draft", () => {
  const now = new Date(at(60));
  const found = (s: string, n: number, ...files: string[]) =>
    ev(s, n, "review.findings", { round: 1, findings: files.map((file) => ({ severity: "major", file, message: `Raw innerHTML with "${file}" text` })) });
  const across = findLessons([found("a", 1, "wizard/ui/a.ts"), found("b", 2, "wizard/ui/b.ts")], { now });
  assert.deepEqual([across.length, across[0].threads, across[0].detail], [1, ["a", "b"], "Raw innerHTML with … text"]);
  assert.match(across[0].suggestion, /factory\/conventions\.yaml or eslint\.config\.js/);
  const within = findLessons([found("a", 1, "src/x.ts", "src/y.ts")], { now });
  assert.deepEqual([within.length, within[0].places], [1, ["a:src/x.ts", "a:src/y.ts"]]);
  assert.deepEqual(findLessons([found("a", 1, "src/x.ts"), found("a", 2, "src/x.ts")], { now }), []);
  const draft = ruleDraft(across[0]);
  assert.ok(draft.startsWith("  # Draft from 2 thread(s) and 2 place(s): wizard/ui/a.ts, wizard/ui/b.ts."));
  assert.ok(draft.includes("\n  - id: raw-innerhtml-with-text\n    files: '^wizard/.*\\.ts$'\n"));
  assert.ok(draft.includes('message: "Raw innerHTML with … text"'));
});

test("decision latency splits waiting by kind of decision and counts hand-offs per thread", () => {
  const events: FactoryEvent[] = [
    ev("a", 0, "session.started"),
    ev("a", 1, "permission.request", { id: "p1" }),
    ev("a", 4, "permission.answer", { id: "p1", by: "human" }),
    ev("a", 5, "permission.request", { id: "p2" }),
    ev("a", 5, "permission.answer", { id: "p2", by: "gate" }),
    ev("a", 6, "agent.stop", "end_turn"),
    ev("a", 26, "proposal.decision", { status: "approved" }),
    ev("a", 30, "repair.stop", { gap: "x" }),
    ev("a", 40, "session.prompt", { prompt: "try again" }),
    ev("b", 0, "session.started"),
    ev("b", 2, "budget.hit", { limit: "minutes" }),
    ev("b", 3, "budget.added", { grants: 2 }),
    ev("wizard", 50, "factory.stopped", { reason: "r" }),
    ev("wizard", 59, "factory.resumed", {}),
  ];
  const waits = Object.fromEntries(decisionWaits(events).map((w) => [w.kind, w.seconds]));
  assert.deepEqual(waits, { permission: [180], proposal: [1200], blocked: [600, 60], stop: [540] });
  assert.equal(handoffsPerThread(events), 2);
  assert.equal(handoffsPerThread([]), undefined);
  assert.equal(median([600, 60]), 330);
  assert.deepEqual([duration(45), duration(330), duration(9000)], ["45 s", "6 min", "2.5 h"]);
  const names = latencyMeasures(events).map((m) => `${m.name}: ${m.value}`);
  assert.deepEqual(names, [
    "Wait for a permission answer: 3 min",
    "Wait for a proposal decision: 20 min",
    "Wait for a person after a block: 6 min",
    "Wait for Resume after a stop: 9 min",
    "Hand-offs per thread: 2",
  ]);
  assert.ok(computeMetrics(events).measures.some((m) => m.name === "Hand-offs per thread"));
});
