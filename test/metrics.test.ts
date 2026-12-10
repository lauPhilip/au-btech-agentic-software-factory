// Tests for src/metrics/compute.ts: measures from Wizard events (proposal approvals, failed checks, time per state, tokens and time per
// thread and per zone) and from git (reverts, rules with a check), and the Wizard's Numbers tab that shows them. A new file because
// test/checks.test.ts is near the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FactoryEvent } from "../src/events/history.ts";
import { computeMetrics, formatMetrics, revertRate, rulesWithChecks, timeInStates, zoneCosts } from "../src/metrics/compute.ts";
import { Hub, type DeskEvent } from "../wizard/server/hub.ts";
import { registerNumbers } from "../wizard/server/numbers.ts";
import { initial, reduce } from "../wizard/ui/state.ts";

const at = (minute: number) => new Date(Date.UTC(2030, 0, 1, 0, minute)).toISOString();
const ev = (session: string, minute: number, type: string, data: unknown = {}, zone?: string): FactoryEvent =>
  ({ schema: 1, at: at(minute), session, type, actor: "wizard", ...(zone ? { zone } : {}), data });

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

test("the Wizard answers metrics.get with the numbers, and the UI keeps them", () => {
  const repo = mkdtempSync(join(tmpdir(), "numbers-"));
  execFileSync("git", ["-C", repo, "init", "-q"]);
  execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "start"]);
  mkdirSync(join(repo, ".factory/wizard"), { recursive: true });
  writeFileSync(join(repo, ".factory/wizard/a.jsonl"), EVENTS.filter((e) => e.session === "a").map((e) => JSON.stringify(e)).join("\n"));
  const hub = new Hub(() => ({ type: "hello" }));
  registerNumbers(hub, repo);
  const got: DeskEvent[] = [];
  hub.attach((e) => void got.push(e)).receive({ type: "metrics.get" });
  const answer = got.find((e) => e.type === "metrics");
  assert.equal((answer?.data as { threads: number }).threads, 1);
  const state = reduce(initial, answer as DeskEvent);
  assert.equal(state.metrics?.measures.find((x) => x.name === "Check failure rate")?.value, "100%");
});
