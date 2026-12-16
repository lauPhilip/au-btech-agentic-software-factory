// Unit tests for the review loop (wizard/server/rounds.ts) with fake deps: clean in one round, fixes then clean, the round cap with the
// needs-human label, a round that changed nothing, a finding that comes back, failing checks after fixes, and minor findings that do not
// count, and each round's findings logged for lessons. Also the PR actions in trigger-deps.ts (push, comment, label by branch in the worktree). A new file because no test covers the loop.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fixPrompt, ReviewLoop, type ReviewFinding, type RoundDeps } from "../wizard/server/rounds.ts";
import { reviewLoop } from "../wizard/server/trigger-deps.ts";

const f = (id: string, severity = "major"): ReviewFinding => ({ id, severity, file: "src/a.ts", line: 3, message: `problem ${id}` });

function setup(checksOk = true) {
  const did: string[] = [];
  const logged: [string, Record<string, unknown>][] = [];
  const deps: RoundDeps = {
    review: async () => void did.push("review"),
    fix: async (_s, text) => void did.push(`fix: ${text.split("\n")[2]}`),
    check: async () => (did.push("check"), { ok: checksOk }),
    push: async () => void did.push("push"),
    comment: async (_s, body) => void did.push(`comment: ${body.split("\n")[0]}`),
    label: async (_s, name) => void did.push(`label ${name}`),
    log: (_s, type, data) => void (logged.push([type, data as Record<string, unknown>]), type === "review.done" && did.push("logged review.done")),
  };
  return { loop: new ReviewLoop(deps), did, logged };
}

test("only minor findings end the loop clean in round one", async () => {
  const { loop, did, logged } = setup();
  loop.start("t", 3);
  assert.ok(loop.busy() && loop.has("t"));
  await loop.onVerdict("t", { verdict: "verified", commit: "aaaaaaa1", findings: [f("1", "minor")] });
  assert.deepEqual(did, [
    "review",
    "comment: **Review round 1** (verified, commit aaaaaaa)",
    "comment: Review loop done: clean after 1 round(s). Ready for a person to review and merge.",
    "logged review.done",
  ]);
  assert.deepEqual(logged.at(-1), ["review.done", { rounds: 1, human: false, reason: "clean after 1 round(s)" }]);
  assert.deepEqual(logged[1], ["review.findings", { round: 1, findings: [{ severity: "minor", file: "src/a.ts", message: "problem 1" }] }]);
  assert.ok(!loop.busy());
});

test("major findings go back to the author, then checks, push and a new review", async () => {
  const { loop, did } = setup();
  loop.start("t", 3);
  await loop.onVerdict("t", { verdict: "not verified", commit: "a1", findings: [f("1")] });
  assert.ok(loop.fixing("t"));
  await loop.onIdle("t");
  await loop.onVerdict("t", { verdict: "verified", commit: "b2", findings: [] });
  assert.deepEqual(did.slice(2, 7), ["fix: - major src/a.ts:3: problem 1", "check", "push", "review", "comment: **Review round 2** (verified, commit b2)"]);
  assert.match(did.at(-2)!, /done: clean after 2 round\(s\)/);
});

test("the round cap, no change, a returning finding and failing checks each stop for a person", async () => {
  const reason = async (steps: (loop: ReviewLoop) => Promise<void>, ok = true) => {
    const { loop, did, logged } = setup(ok);
    loop.start("t", 2);
    await steps(loop);
    assert.ok(did.includes("label needs-human"));
    return logged.find(([type]) => type === "review.done")?.[1].reason;
  };
  const round = async (loop: ReviewLoop, commit: string, ids: string[]) => {
    await loop.onVerdict("t", { verdict: "not verified", commit, findings: ids.map((id) => f(id)) });
    await loop.onIdle("t");
  };
  assert.equal(await reason(async (l) => (await round(l, "a", ["1"]), await round(l, "b", ["2"]))), "2 review rounds and still 1 major or blocker finding(s)");
  assert.equal(await reason(async (l) => (await round(l, "a", ["1"]), await round(l, "a", ["2"]))), "the last round changed nothing");
  assert.equal(await reason(async (l) => (await round(l, "a", ["1"]), await round(l, "b", ["1"]))), "a finding came back after a fix: src/a.ts:3 problem 1");
  assert.equal(await reason(async (l) => round(l, "a", ["1"]), false), "checks fail after the fixes in round 1");
});

test("the fix prompt lists findings and lets the author push back", () => {
  assert.match(
    fixPrompt(2, [f("9", "blocker")]),
    /^Review round 2 found these problems[\s\S]*- blocker src\/a\.ts:3: problem 9[\s\S]*say why in your last message/,
  );
});

test("PR actions push the branch and comment and label the PR by its branch, in the worktree", async () => {
  const ran: string[] = [];
  const threads = {
    list: () => [{ id: "t", branch: "wizard/fix-21", worktree: "/w/t" }],
    verify: async () => "v",
    prompt: async () => undefined,
    check: async () => ({ ok: true }),
  };
  const loop = reviewLoop(
    threads,
    () => undefined,
    async (cmd, args, cwd) => (ran.push(`${cwd} ${cmd} ${args.join(" ")}`), ""),
  );
  loop.start("t", 1);
  await loop.onVerdict("t", { verdict: "not verified", commit: "a", findings: [f("1")] });
  assert.deepEqual(ran.slice(0, 3), [
    "/w/t gh pr comment wizard/fix-21 --body **Review round 1** (not verified, commit a)\n\n- major src/a.ts:3: problem 1",
    "/w/t gh label create needs-human --color B60205",
    "/w/t gh pr edit wizard/fix-21 --add-label needs-human",
  ]);
});
