// Unit tests for the trigger gate (wizard/server/admit.ts) with fake GitHub answers and events: who may start work (write, triage, the
// label from a teammate, an outsider), every skip reason (off, STOP, handled, not new, no label, paused, daily limit), self-pause on two
// Verify rejects or a revert, and the trust stages per zone. A new file because no existing test covers triggers.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { FactoryEvent } from "../src/events/history.ts";
import { admit, blockedZone, paused, trustStage, type AdmitDeps, type Permission } from "../wizard/server/admit.ts";
import { readTriggers } from "../wizard/server/triggers.ts";
import { DEFAULT_NIGHT } from "../wizard/server/night.ts";
import type { PolledIssue } from "../wizard/server/poll.ts";

const SINCE = "2030-01-01T09:00:00Z";
const issue = (author: string, labels: string[] = [], created = "2030-01-01T10:00:00Z"): PolledIssue => ({
  number: 7,
  title: "Fix it",
  body: "",
  author,
  association: "NONE",
  labels,
  created,
  updated: created,
});
const ev = (type: string, d: Record<string, unknown>, session = "s1", at = "2030-01-01T10:00:00Z"): FactoryEvent =>
  ({ schema: 1, at, session, type, actor: "wizard", data: d }) as FactoryEvent;
const PERMS: Record<string, Permission> = { mia: "write", tom: "triage", eve: "read" };

function deps(events: FactoryEvent[] = [], labeler?: string, stop?: string): AdmitDeps {
  return {
    permission: async (l) => PERMS[l] ?? "none",
    labeler: async () => labeler,
    events: () => events,
    stopped: () => stop,
    now: () => new Date("2030-01-01T12:00:00Z"),
  };
}
const trigger = (raw: Record<string, unknown>) => readTriggers([raw], DEFAULT_NIGHT)[0];
const team = trigger({ name: "Team" });

test("an author with write access gets in; an outsider does not", async () => {
  assert.deepEqual(await admit(issue("mia"), team, SINCE, deps()), { ok: true, via: "mia has write access" });
  assert.deepEqual(await admit(issue("eve"), team, SINCE, deps()), { ok: false, reason: "eve has no write access and no teammate added the factory label" });
  assert.equal((await admit(issue("tom"), team, SINCE, deps())).ok, false);
  assert.equal((await admit(issue("tom"), trigger({ name: "T", from: "triage" }), SINCE, deps())).ok, true);
});

test("an outsider's issue gets in once a teammate adds the label, not when the outsider does", async () => {
  assert.deepEqual(await admit(issue("eve", ["factory"]), team, SINCE, deps([], "tom")), { ok: true, via: "tom added the factory label" });
  assert.equal((await admit(issue("eve", ["factory"]), team, SINCE, deps([], "eve"))).ok, false);
  const label = trigger({ name: "L", on: "issue.labeled", from: "label" });
  assert.deepEqual(await admit(issue("mia", ["factory"]), label, SINCE, deps([], "eve")), { ok: false, reason: "no teammate added the factory label" });
  assert.deepEqual(await admit(issue("mia"), label, SINCE, deps()), { ok: false, reason: "no factory label" });
});

test("every skip reason is named", async () => {
  const reason = async (d: AdmitDeps, t = team, i = issue("mia")) => {
    const r = await admit(i, t, SINCE, d);
    return r.ok ? "" : r.reason;
  };
  assert.equal(await reason(deps(), trigger({ name: "T", enabled: false })), "trigger is off");
  assert.equal(await reason(deps([], undefined, "factory/STOP is in the repo")), "factory/STOP is in the repo");
  assert.equal(await reason(deps([ev("trigger.fired", { trigger: "Other", issue: 7 })])), "already handled; edits do not restart it");
  assert.equal(await reason(deps(), team, issue("mia", [], "2030-01-01T08:00:00Z")), "not new since the last look");
  const five = [1, 2, 3, 4, 5].map((n) => ev("trigger.fired", { trigger: "Team", issue: 100 + n }));
  assert.equal(await reason(deps(five)), "limit of 5 a day");
  const yesterday = five.map((e) => ({ ...e, at: "2029-12-31T10:00:00Z" }));
  assert.equal(await reason(deps(yesterday)), "");
});

test("a trigger pauses itself after two Verify rejects in a row or a revert", () => {
  const started = [ev("trigger.fired", { trigger: "Team", issue: 1, session: "a" }), ev("trigger.fired", { trigger: "Team", issue: 2, session: "b" })];
  const reject = (s: string, at: string, verdict = "not verified") => ev("verify.verdict", { verdict }, s, at);
  assert.equal(paused("Team", [...started, reject("a", "2030-01-01T10:01:00Z")]), undefined);
  assert.equal(paused("Team", [...started, reject("a", "2030-01-01T10:01:00Z"), reject("b", "2030-01-01T10:02:00Z")]), "two Verify rejects in a row");
  assert.equal(paused("Team", [...started, reject("a", "2030-01-01T10:01:00Z"), reject("b", "2030-01-01T10:02:00Z", "verified")]), undefined);
  assert.equal(paused("Other", [...started, reject("a", "2030-01-01T10:01:00Z"), reject("b", "2030-01-01T10:02:00Z")]), undefined);
  const pr = ev("pr.opened", { url: "https://github.com/o/r/pull/42" }, "a");
  assert.equal(paused("Team", [...started, pr, ev("change.reverted", { pr: 42 }, "git")]), "pull request #42 was reverted");
  assert.equal(paused("Team", [...started, pr, ev("change.reverted", { pr: 43 }, "git")]), undefined);
});

test("trust stages: low, high after 8 of the last 10 verified with no proof gaps, factory when also auto", async () => {
  const verdicts = (ok: number, total = 10) =>
    Array.from({ length: total }, (_, i) =>
      ev("verify.verdict", { verdict: i < ok ? "verified" : "not verified" }, `t${i}`, `2030-01-01T10:${String(i).padStart(2, "0")}:00Z`),
    );
  assert.equal(trustStage(verdicts(9, 9), "auto"), "low");
  assert.equal(trustStage(verdicts(7), "auto"), "low");
  assert.equal(trustStage(verdicts(8), "manual"), "high");
  assert.equal(trustStage(verdicts(8), "auto"), "factory");
  const proof = (i: number, status: string, commit = "c1") => ev("proof.checked", { commit, status }, `t${i}`, "2030-01-01T11:00:00Z");
  const withCommit = verdicts(8).map((e) => ({ ...e, data: { ...(e.data as object), commit: "c1" } }));
  assert.equal(trustStage([...withCommit, proof(0, "proven")], "auto"), "factory");
  assert.equal(trustStage([...withCommit, proof(0, "gaps")], "auto"), "low");
  assert.equal(trustStage([...withCommit, proof(1, "not proven")], "auto"), "low");
  assert.equal(trustStage([...withCommit, proof(1, "gaps", "c0")], "auto"), "factory");
  const modes = { docs: "auto", billing: "manual" } as const;
  assert.equal(blockedZone(["docs"], modes, verdicts(10)), undefined);
  assert.equal(blockedZone(["docs", "billing"], modes, verdicts(10)), "zone billing is at the high trust stage, not factory");
  assert.equal(blockedZone([], modes, verdicts(10)), "Classify named no zones");
});
