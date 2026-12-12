// Tests for the event history and export in src/events/: autonomy changes, decision records and reverts read from git, reopened issues, checked against factory/events.schema.json,
// the CSV and OCEL 2.0 files the export writes, and notes people add to the log. A new file because test/checks.test.ts is near the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { autonomyHistory, decisionHistory } from "../src/events/history.ts";
import { exportEvents, outcome } from "../src/events/export.ts";
import { reopenedIssues, revertHistory, strictestZone } from "../src/events/followup.ts";
import { event, logStatus, saveConsent } from "../wizard/server/log.ts";

test("autonomy changes and decision records come from git and export as CSV and OCEL", () => {
  const repo = mkdtempSync(join(tmpdir(), "events-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" });
  const commit = (author: string, message: string) => git("-c", `user.name=${author}`, "-c", "user.email=a@example.org", "commit", "-qam", message);
  git("init", "-q");
  mkdirSync(join(repo, "factory/decisions"), { recursive: true });
  writeFileSync(join(repo, "factory/autonomy.yaml"), "zones:\n  - { name: docs, level: 1 }\n");
  git("add", ".");
  commit("Ada Lovelace", "start");
  writeFileSync(join(repo, "factory/autonomy.yaml"), "zones:\n  - { name: docs, level: 2 }\n");
  writeFileSync(join(repo, "factory/decisions/0000-same.md"), "# 0000\n");
  git("add", ".");
  commit("Ada Lovelace", "level 2 is still manual");
  writeFileSync(join(repo, "factory/autonomy.yaml"), "zones:\n  - { name: docs, mode: auto }\n");
  writeFileSync(join(repo, "factory/decisions/0001-docs.md"), "# 0001\n");
  git("add", ".");
  commit("Claude", "raise docs");

  const history = autonomyHistory(repo);
  assert.deepEqual(history.map((e) => [e.zone, e.mode, e.actor, e.data]), [["docs", "manual", "human", { from: null, to: "manual" }], ["docs", "auto", "agent", { from: "manual", to: "auto" }]]);
  const decisions = decisionHistory(repo);
  assert.deepEqual(decisions.map((e) => [e.type, e.on_behalf_of, e.data]), [["decision.recorded", "person", { path: "factory/decisions/0000-same.md" }], ["decision.recorded", "Claude", { path: "factory/decisions/0001-docs.md" }]].map(([t, w, d]) => [t, w === "person" ? "Ada Lovelace" : w, d]));
  const valid = new Ajv2020().compile(JSON.parse(readFileSync("factory/events.schema.json", "utf8")));
  assert.ok([...history, ...decisions].every((e) => valid(e)), JSON.stringify(valid.errors));

  mkdirSync(join(repo, ".factory/wizard"), { recursive: true });
  const line = { schema: 1, at: "2030-01-01T00:00:00Z", session: "t1", type: "permission.auto", actor: "gate", zone: "docs", level: 3, repo: "acme/web", data: { verdict: "allow" } };
  assert.ok(valid(line), JSON.stringify(valid.errors));
  writeFileSync(join(repo, ".factory/wizard/t1.jsonl"), `${JSON.stringify(line)}\n${JSON.stringify({ type: "old" })}\n`);
  assert.equal(exportEvents(repo), 5);
  const csv = readFileSync(join(repo, ".factory/export/events.csv"), "utf8").trim().split("\n");
  assert.equal(csv[0], "at,session,type,actor,source,zone,mode,on_behalf_of,outcome,repo");
  assert.ok(!csv.join("\n").includes("Ada Lovelace"));
  assert.match(csv[5], /permission\.auto,gate,,docs,auto,,allow,acme\/web$/);
  const ocel = JSON.parse(readFileSync(join(repo, ".factory/export/events.ocel.json"), "utf8"));
  assert.equal(ocel.events.length, 5);
  assert.ok(ocel.objects.some((o: { id: string }) => o.id === "zone:docs"));
  assert.deepEqual(ocel.events[4].relationships.map((r: { objectId: string }) => r.objectId), ["session:t1", "zone:docs", "repo:acme/web"]);
});

function prRepo() {
  const repo = mkdtempSync(join(tmpdir(), "followup-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=Ada", "-c", "user.email=a@example.org", ...args], { encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  mkdirSync(join(repo, "factory"), { recursive: true });
  writeFileSync(join(repo, "factory/autonomy.yaml"), readFileSync("factory/autonomy.yaml", "utf8"));
  git("add", ".");
  git("commit", "-qm", "start");
  git("checkout", "-q", "-b", "feature");
  mkdirSync(join(repo, "src"), { recursive: true });
  writeFileSync(join(repo, "src/a.ts"), "export const a = 1;\n");
  writeFileSync(join(repo, "README.md"), "# a\n");
  git("add", ".");
  git("commit", "-qm", "(add): a");
  const original = git("rev-parse", "HEAD");
  git("checkout", "-q", "main");
  git("merge", "-q", "--no-ff", "feature", "-m", "Merge pull request #7 from ada/feature");
  const merge = git("rev-parse", "HEAD");
  return { repo, git, original, merge };
}

test("a revert links back to the original commit, its PR and its strictest zone", () => {
  const { repo, git, original } = prRepo();
  git("revert", "--no-edit", original);
  const [e] = revertHistory(repo);
  assert.equal(e.type, "change.reverted");
  assert.deepEqual([e.zone, e.mode, e.on_behalf_of], ["docs", "auto", "Ada"]);
  assert.deepEqual({ ...(e.data as object), revert: "x" }, { revert: "x", original, pr: 7 });
  const valid = new Ajv2020().compile(JSON.parse(readFileSync("factory/events.schema.json", "utf8")));
  assert.ok(valid(e), JSON.stringify(valid.errors));
  exportEvents(repo);
  assert.match(readFileSync(join(repo, ".factory/export/events.csv"), "utf8"), /change\.reverted,human,commit [0-9a-f]{7},docs,auto,person-1,/);
  assert.deepEqual(strictestZone(repo, ["README.md", "factory/x.yaml"]), { zone: "governance", mode: "manual" });
});

test("a reopened issue links to the PR whose merge closed it, and pull requests are skipped", () => {
  const { repo, merge } = prRepo();
  const calls: string[] = [];
  const gh = (path: string) => {
    calls.push(path);
    if (path.startsWith("issues/events")) {
      return [
        { event: "reopened", created_at: "2030-01-02T00:00:00Z", actor: { login: "lau" }, issue: { number: 3 } },
        { event: "reopened", created_at: "2030-01-02T00:00:00Z", issue: { number: 9, pull_request: {} } },
      ];
    }
    return [
      { event: "closed", created_at: "2030-01-01T00:00:00Z", commit_id: merge },
      { event: "closed", created_at: "2030-01-03T00:00:00Z", commit_id: "later" },
    ];
  };
  const [e, ...rest] = reopenedIssues(repo, gh);
  assert.equal(rest.length, 0);
  assert.deepEqual(calls, ["issues/events?per_page=100", "issues/3/events?per_page=100"]);
  assert.deepEqual([e.type, e.on_behalf_of, e.zone, e.mode], ["issue.reopened", "lau", "docs", "auto"]);
  assert.deepEqual(e.data, { issue: 3, pr: 7, closed_by: merge });
});

test("a note a person adds is a valid human event, and the window knows the log mode", () => {
  const valid = new Ajv2020().compile(JSON.parse(readFileSync("factory/events.schema.json", "utf8")));
  const note = event("t1", "note.added", { text: "we argued about this approval" });
  assert.equal(note.actor, "human");
  assert.ok(valid(note), JSON.stringify(valid.errors));
  const repo = mkdtempSync(join(tmpdir(), "log-status-"));
  const study = { participant: "p-03", study: "https://example.org" };
  assert.deepEqual([logStatus(repo, "off"), logStatus(repo, "local"), logStatus(repo, "research", study)], [{ mode: "off" }, { mode: "local" }, { mode: "local" }]);
  saveConsent(repo, study);
  assert.deepEqual(logStatus(repo, "research", study), { mode: "research", participant: "p-03" });
});

test("the export's outcome column shows the decision of an acceptance and the verdict of a verifier", () => {
  const ev = (type: string, data: unknown) => ({ schema: 1 as const, at: "2026-12-10T10:00:00Z", session: "s", type, actor: "human" as const, data });
  assert.equal(outcome(ev("acceptance", { what: "change", decision: "draft PR", verdict: { verdict: "verified" } })), "draft PR");
  assert.equal(outcome(ev("verify.verdict", { commit: "c", verdict: "not verified" })), "not verified");
});
