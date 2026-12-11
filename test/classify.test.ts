// Tests for the Classify station in wizard/server/classify.ts and its lead tools: new issues are the open ones with no verdict label,
// a verdict adds only allowed labels and its verdict label, needs-info and out-of-scope post the reason, and each verdict is logged.
// With several repos, issues come from every linked repo with that repo's labels, and a verdict goes to the repo the lead names.
// Issues carry their done-when criteria and dependencies, and one without criteria cannot be ready. grill_issue posts the grill result and closes killed issues.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { Classifier, DEFAULT_CLASSIFY, loadClassify, readClassify, RepoClassifiers, type Gh } from "../wizard/server/classify.ts";
import { event } from "../wizard/server/log.ts";
import { ThreadTools } from "../wizard/server/tools.ts";
import type { Sessions } from "../wizard/server/sessions.ts";
import { readProject } from "../wizard/server/projects.ts";

const ISSUES = [
  { number: 1, title: "Login breaks", body: `### Done when\n\n- [ ] Login works again\n- A test pins it\n\n### Depends on\n\n#4, #5\n\n${"x".repeat(2500)}`, labels: [] },
  { number: 2, title: "Done already", body: "", labels: [{ name: "factory" }] },
  { number: 3, title: "Vague", body: "make it better", labels: [{ name: "bug" }] },
];

function fakeGh(calls: string[][]): Gh {
  return async (args) => {
    calls.push(args);
    if (args[0] === "label") throw new Error("already exists");
    return args[1] === "list" ? JSON.stringify(ISSUES) : "";
  };
}

test("the classify settings come from factory/wizard.yaml, with defaults", () => {
  assert.deepEqual(readClassify(undefined), DEFAULT_CLASSIFY);
  assert.deepEqual(readClassify({ labels: ["a"], verdicts: { ready: "go" } }).verdicts, { ...DEFAULT_CLASSIFY.verdicts, ready: "go" });
  assert.equal(readClassify({ require_done_when: false }).require_done_when, false);
  assert.deepEqual(loadClassify("."), DEFAULT_CLASSIFY);
});

test("new issues have no verdict label, and a verdict adds allowed labels, comments and is logged", async () => {
  const calls: string[][] = [];
  const logged: [string, string, unknown, unknown][] = [];
  const classifier = new Classifier(fakeGh(calls), DEFAULT_CLASSIFY, (s, t, d, w) => void logged.push([s, t, d, w]));
  const tools = new ThreadTools({} as Sessions, readProject(".", "factory"), async () => true, () => [], () => false, classifier);
  const listed = JSON.parse(await tools.call("list_new_issues", {}));
  assert.deepEqual(listed.issues.map((i: { number: number }) => i.number), [1, 3]);
  assert.equal(listed.issues[0].body.length, 2001);
  assert.deepEqual([listed.issues[0].done_when, listed.issues[0].depends_on, listed.issues[1].done_when], [["Login works again", "A test pins it"], [4, 5], []]);
  await assert.rejects(tools.call("classify_issue", { issue: 3, verdict: "ready", reason: "x" }), /no "Done when" criteria, so it cannot be ready/);
  assert.deepEqual(listed.labels, DEFAULT_CLASSIFY.labels);

  assert.equal(await tools.call("classify_issue", { issue: 1, verdict: "ready", labels: ["bug", "size:small"], zones: ["wizard"], reason: "Clear repro." }), "issue #1: ready, labels bug, size:small, factory");
  assert.deepEqual(calls.at(-1), ["issue", "edit", "1", "--add-label", "bug,size:small,factory"]);
  await tools.call("classify_issue", { issue: 3, verdict: "needs-info", reason: "Which page is slow?" });
  assert.deepEqual(calls.at(-1)?.slice(0, 3), ["issue", "comment", "3"]);
  assert.match(calls.at(-1)?.[4] ?? "", /^Needs more info: Which page is slow\?/);
  assert.deepEqual(logged.map(([s, t, d]) => [s, t, (d as { verdict: string }).verdict]), [["classify", "issue.classified", "ready"], ["classify", "issue.classified", "needs-info"]]);
  const valid = new Ajv2020().compile(JSON.parse(readFileSync("factory/events.schema.json", "utf8")));
  assert.ok(valid(event("classify", "issue.classified", logged[0][2], { actor: "agent" })), JSON.stringify(valid.errors));

  await assert.rejects(tools.call("classify_issue", { issue: 1, verdict: "ready", labels: ["urgent"], reason: "x" }), /not in factory\/wizard.yaml classify.labels: urgent/);
  await assert.rejects(tools.call("classify_issue", { issue: 1, verdict: "maybe", reason: "x" }), /verdict is one of/);
  await assert.rejects(tools.call("classify_issue", { issue: 1, verdict: "ready" }), /needs a reason/);
  await assert.rejects(tools.call("classify_issue", { verdict: "ready", reason: "x" }), /issue number/);
  assert.equal(await new ThreadTools({} as Sessions, readProject(".", "factory")).call("list_new_issues", {}), "the Classify station is not set up");
});

test("grill_issue posts go and reshape results, and a kill labels the issue killed and closes it as not planned", async () => {
  const calls: string[][] = [];
  const logged: [string, string, unknown, unknown][] = [];
  const classifier = new Classifier(fakeGh(calls), DEFAULT_CLASSIFY, (s, t, d, w) => void logged.push([s, t, d, w]));
  const tools = new ThreadTools({} as Sessions, readProject(".", "factory"), async () => true, () => [], () => false, classifier);
  assert.equal(await tools.call("grill_issue", { issue: 1, verdict: "go", goals: ["faster reviews"], reason: "Fits the intent." }), "issue #1: go, result posted");
  assert.deepEqual(calls[0].slice(0, 3), ["issue", "comment", "1"]);
  assert.match(calls[0][4], /^Grill: go: Fits the intent\.\n\nGoals: faster reviews/);
  assert.equal(await tools.call("grill_issue", { issue: 3, verdict: "kill", reason: "Serves no goal." }), "issue #3: kill, labelled killed and closed as not planned");
  assert.deepEqual(calls.slice(1, 4).map((c) => c.slice(0, 3).join(" ")), ["issue comment 3", "label create killed", "issue edit 3"]);
  assert.deepEqual(calls.at(-1), ["issue", "close", "3", "--reason", "not planned"]);
  const valid = new Ajv2020({ allErrors: true }).compile(JSON.parse(readFileSync("factory/events.schema.json", "utf8")));
  assert.deepEqual(logged.map(([, t, d]) => [t, (d as { verdict: string }).verdict]), [["intent.grilled", "go"], ["intent.grilled", "kill"]]);
  assert.ok(valid(event("classify", "intent.grilled", logged[1][2], { actor: "agent" })), JSON.stringify(valid.errors));
  await assert.rejects(tools.call("grill_issue", { issue: 1, verdict: "maybe", reason: "x" }), /verdict is one of go, reshape, kill/);
  await assert.rejects(tools.call("grill_issue", { issue: 1, verdict: "go" }), /needs a reason/);
  assert.equal(await new ThreadTools({} as Sessions, readProject(".", "factory")).call("grill_issue", {}), "the Grill station is not set up");
});

test("with several repos, issues come from each linked repo with its labels, and the verdict goes to the named repo", async () => {
  const calls: Record<string, string[][]> = { "/web": [], "/api": [] };
  const repos = [
    { github: "acme/web", path: "/web", state: "linked" },
    { github: "acme/api", path: "/api", state: "linked" },
    { github: "acme/billing", path: "/billing", state: "read only" },
  ];
  const labels = (path: string) => ({ ...DEFAULT_CLASSIFY, labels: path === "/api" ? ["api"] : ["web"] });
  let made = 0;
  const station = new RepoClassifiers(() => repos, (path) => (made++, new Classifier(fakeGh(calls[path]), labels(path), () => undefined)));
  const listed = JSON.parse(await station.newIssues());
  assert.deepEqual(listed.repos.map((r: { repo: string; labels: string[] }) => [r.repo, r.labels]), [["acme/web", ["web"]], ["acme/api", ["api"]]]);
  await assert.rejects(station.classify({ issue: 1, verdict: "ready", reason: "x" }), /needs repo, one of acme\/web, acme\/api/);
  await assert.rejects(station.classify({ issue: 1, verdict: "ready", reason: "x", repo: "acme/billing" }), /needs repo/);
  assert.equal(await station.classify({ issue: 1, verdict: "ready", labels: ["api"], reason: "x", repo: "Acme/API" }), "issue #1: ready, labels api, factory");
  assert.deepEqual([calls["/web"].length, calls["/api"].at(-1)], [1, ["issue", "edit", "1", "--add-label", "api,factory"]]);
  await assert.rejects(station.grill({ issue: 1, verdict: "go", reason: "x" }), /grill_issue needs repo/);
  assert.equal(await station.grill({ issue: 1, verdict: "go", reason: "x", repo: "acme/web" }), "issue #1: go, result posted");
  assert.equal(made, 2, "one classifier per repo, kept between listing and classifying");
  const one = new RepoClassifiers(() => repos.slice(0, 1), (path) => new Classifier(fakeGh(calls[path]), labels(path), () => undefined));
  assert.deepEqual(JSON.parse(await one.newIssues()).labels, ["web"]);
});
