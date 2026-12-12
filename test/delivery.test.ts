// Unit tests for the delivery runner in src/delivery/ and the Wizard's Deliver tab: config checks, commands filled in, deploy then smoke,
// and when a failed smoke check rolls back on its own, asks a person, or leaves things alone. Each run leaves a deploy record. Commands run through a fake exec, so nothing is deployed.
// The step before delivery, openDraftPr, pushes the branch to origin and runs a fake `gh pr create --draft` (Linux and macOS only).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { parse } from "yaml";
import { checkDelivery, fill, readState } from "../src/delivery/config.ts";
import { modeOf, readAutonomyFile, strictestMode } from "../src/autonomy.ts";
import { deliver, rollBack, type Exec } from "../src/delivery/run.ts";
import { deliverView } from "../wizard/server/deliver.ts";
import { openDraftPr } from "../wizard/server/review.ts";
import { reduceDeliver } from "../wizard/ui/deliver.ts";

const ROOT = resolve(import.meta.dirname, "..");
const SCHEMA = JSON.parse(readFileSync(join(ROOT, "factory/delivery.schema.json"), "utf8"));

function repo(onFail: "ask" | "auto" = "ask") {
  const dir = mkdtempSync(join(tmpdir(), "factory-deliver-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();
  const commit = (files: Record<string, string>) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    git("add", ".");
    git("-c", "user.name=Ada", "-c", "user.email=ada@example.org", "commit", "-qm", "change");
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  for (const file of ["factory/autonomy.yaml", "factory/delivery.schema.json"]) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    copyFileSync(join(ROOT, file), join(dir, file));
  }
  const yaml = readFileSync(join(ROOT, "factory/delivery.yaml"), "utf8").replace("on_smoke_fail: ask", `on_smoke_fail: ${onFail}`);
  writeFileSync(join(dir, "factory/delivery.yaml"), yaml);
  writeFileSync(join(dir, ".gitignore"), ".factory/\n");
  return { dir, git, commit, first: commit({ "README.md": "start\n" }) };
}

function fake(fail: string[] = []): { exec: Exec; ran: string[] } {
  const ran: string[] = [];
  return { ran, exec: async (command) => (ran.push(command), { ok: !fail.some((f) => command.startsWith(f)), output: `ran ${command}` }) };
}

const quiet = () => undefined;

test("the template's delivery.yaml passes its schema, and a broken one names the problem", () => {
  assert.deepEqual(checkDelivery(parse(readFileSync(join(ROOT, "factory/delivery.yaml"), "utf8")), SCHEMA), []);
  const bad = { version: 1, environments: [{ name: "Prod", deploy: "x", smoke: "x" }, { name: "Prod", deploy: "x", smoke: "x", rollback: "x" }] };
  const rules = checkDelivery(bad, SCHEMA).map((v) => v.rule);
  assert.ok(rules.includes("delivery-schema"));
  const twice = { version: 1, environments: [1, 2].map(() => ({ name: "prod", deploy: "x", smoke: "x", rollback: "x" })) };
  assert.equal(checkDelivery(twice, SCHEMA)[0].rule, "delivery-duplicate");
});

test("fill puts the commit, the last good commit and the environment into a command", () => {
  assert.equal(fill("go {sha} {previous} {env}", { sha: "abc", previous: "def", env: "staging" }), "go abc def staging");
  assert.equal(fill("back to {previous}", { sha: "abc", env: "staging" }), "back to ");
});

test("a good deploy runs before, deploy and smoke, then records the commit as the last good one", async () => {
  const { dir, first } = repo();
  const { exec, ran } = fake();
  const events: string[] = [];
  const r = await deliver({ repo: dir, env: "staging", by: "Ada", exec, log: (type) => events.push(type) });
  assert.equal(r.ok, true);
  assert.deepEqual(ran, [`echo build ${first}`, `echo deploy ${first} to staging`, "echo smoke check staging"]);
  assert.deepEqual(events, ["deploy.started", "deploy.finished"]);
  assert.equal(readState(dir).staging.current, first);
});

test("each deploy and rollback leaves a record with who, what, the acceptance behind it and the result", async () => {
  const { dir, first, commit } = repo();
  mkdirSync(join(dir, ".factory/wizard"), { recursive: true });
  writeFileSync(join(dir, ".factory/wizard/t1.jsonl"), `${JSON.stringify({ at: "2026-12-11T10:00:00Z", session: "t1", type: "acceptance", data: { what: "change", decision: "draft PR", commit: first } })}\n`);
  await deliver({ repo: dir, env: "staging", by: "Ada", exec: fake().exec, log: quiet });
  const second = commit({ "README.md": "next\n" });
  await deliver({ repo: dir, env: "staging", by: "Ada", exec: fake().exec, log: quiet });
  await rollBack({ repo: dir, env: "staging", by: "Bo", exec: fake().exec, log: quiet });
  const records = readdirSync(join(dir, ".factory/deploys")).sort().map((f) => JSON.parse(readFileSync(join(dir, ".factory/deploys", f), "utf8")));
  assert.deepEqual(records.map((r) => [r.kind, r.commit, r.by, r.ok]), [["deploy", first, "Ada", true], ["deploy", second, "Ada", true], ["rollback", second, "Bo", true]]);
  assert.deepEqual(records[0].acceptance, { at: "2026-12-11T10:00:00Z", session: "t1", commit: first, what: "change", decision: "draft PR" });
  assert.deepEqual([records[1].acceptance, records[1].previous, records[1].steps.map((s: { name: string }) => s.name)], [null, first, ["before", "deploy", "smoke"]]);
});

test("a failed before command stops the deploy before anything changes", async () => {
  const { dir } = repo();
  const { exec, ran } = fake(["echo build"]);
  const r = await deliver({ repo: dir, env: "staging", by: "Ada", exec, log: quiet });
  assert.equal(r.ok, false);
  assert.match(r.reason ?? "", /nothing was deployed/);
  assert.equal(ran.length, 1);
  assert.deepEqual(readState(dir), {});
});

test("only commits on the branch can be deployed, and unknown environments are named", async () => {
  const { dir, git, commit } = repo();
  git("checkout", "-q", "-b", "side");
  const side = commit({ "docs/a.md": "a\n" });
  await assert.rejects(deliver({ repo: dir, env: "staging", sha: side, by: "Ada", exec: fake().exec, log: quiet }), /not on main/);
  await assert.rejects(deliver({ repo: dir, env: "prod", by: "Ada", exec: fake().exec, log: quiet }), /no environment "prod".*staging/);
});

test("a failed smoke check asks a person, and rolls back to the last good commit only on yes", async () => {
  const { dir, git, first, commit } = repo("ask");
  await deliver({ repo: dir, env: "staging", by: "Ada", exec: fake().exec, log: quiet });
  git("checkout", "-q", "main");
  const second = commit({ "src/a.ts": "export const a = 1;\n" });
  const questions: string[] = [];
  const no = await deliver({ repo: dir, env: "staging", by: "Ada", exec: fake(["echo smoke"]).exec, log: quiet, ask: async (q) => (questions.push(q), false) });
  assert.equal(no.rolledBack, false);
  assert.match(questions[0], new RegExp(`Roll back to ${first.slice(0, 7)}`));
  const { exec, ran } = fake(["echo smoke"]);
  const events: string[] = [];
  const yes = await deliver({ repo: dir, env: "staging", by: "Ada", exec, log: (type) => events.push(type), ask: async () => true });
  assert.equal(yes.rolledBack, true);
  assert.equal(ran.at(-1), `echo roll back staging to ${first}`);
  assert.deepEqual(events, ["deploy.started", "deploy.rolled_back", "deploy.finished"]);
  assert.equal(readState(dir).staging.current, first);
  assert.notEqual(second, first);
});

test("auto rollback skips the person only when every zone touched is auto", async () => {
  const { dir, commit } = repo("auto");
  await deliver({ repo: dir, env: "staging", by: "Ada", exec: fake().exec, log: quiet });
  commit({ "docs/guide.md": "docs are auto\n" });
  const asked: string[] = [];
  const ask = async (q: string) => (asked.push(q), false);
  const docs = await deliver({ repo: dir, env: "staging", by: "Ada", exec: fake(["echo smoke"]).exec, log: quiet, ask });
  assert.equal(docs.rolledBack, true, docs.reason);
  assert.equal(asked.length, 0);
  commit({ "rules/a.md": "governance is manual\n" });
  const code = await deliver({ repo: dir, env: "staging", by: "Ada", exec: fake(["echo smoke"]).exec, log: quiet, ask });
  assert.equal(code.rolledBack, false);
  assert.equal(asked.length, 1);
  assert.match(code.reason ?? "", /manual zone governance/);
});

test("strictestMode: manual wins over auto across all changed files, and an old level reads as a mode", () => {
  const map = readAutonomyFile(ROOT);
  assert.deepEqual(strictestMode(map, ["README.md"]), { mode: "auto", zone: "docs" });
  assert.deepEqual(strictestMode(map, ["README.md", "factory/autonomy.yaml"]), { mode: "manual", zone: "governance" });
  assert.deepEqual(strictestMode(map, ["unknown/x.bin"]), { mode: "manual", zone: "default" });
  assert.deepEqual([modeOf({ level: 2 }), modeOf({ level: 4 }), modeOf({ mode: "auto", level: 1 })], ["manual", "auto", "auto"]);
});

test("a manual rollback goes to the commit before the current one and needs one to exist", async () => {
  const { dir, first, commit } = repo();
  await deliver({ repo: dir, env: "staging", by: "Ada", exec: fake().exec, log: quiet });
  await assert.rejects(rollBack({ repo: dir, env: "staging", by: "Ada", exec: fake().exec, log: quiet }), /nothing to roll back to/);
  const second = commit({ "docs/b.md": "b\n" });
  await deliver({ repo: dir, env: "staging", by: "Ada", exec: fake().exec, log: quiet });
  assert.deepEqual([readState(dir).staging.current, readState(dir).staging.previous], [second, first]);
  const { exec, ran } = fake();
  const r = await rollBack({ repo: dir, env: "staging", by: "Ada", exec, log: quiet });
  assert.equal(r.ok, true);
  assert.deepEqual(ran, [`echo roll back staging to ${first}`]);
  assert.equal(readState(dir).staging.current, first);
});

test("the Wizard's Deliver view shows the running commit, the one waiting, and says when there is no config", async () => {
  const { dir, first, commit } = repo("auto");
  assert.deepEqual(deliverView(dir).environments, [{ name: "staging", waiting: first, auto: true }]);
  await deliver({ repo: dir, env: "staging", by: "Ada", exec: fake().exec, log: quiet });
  const second = commit({ "docs/c.md": "c\n" });
  const [env] = deliverView(dir).environments;
  assert.deepEqual([env.current, env.waiting], [first, second]);
  assert.match(deliverView(mkdtempSync(join(tmpdir(), "empty-"))).error ?? "", /No factory\/delivery\.yaml yet/);
});

test("the Deliver tab state follows running, the rollback question and the result", () => {
  let s = reduceDeliver(undefined, { type: "deliver", data: { environments: [{ name: "staging", auto: false }] } });
  s = reduceDeliver(s, { type: "deliver.running", data: { env: "staging" } });
  assert.equal(s.running, "staging");
  s = reduceDeliver(s, { type: "deliver.ask", data: { env: "staging", question: "Roll back?" } });
  assert.deepEqual(s.ask, { env: "staging", question: "Roll back?" });
  s = reduceDeliver(s, { type: "deliver.answer", data: { env: "staging", yes: true } });
  assert.equal(s.ask, undefined);
  s = reduceDeliver(s, { type: "deliver.result", data: { env: "staging", ok: true, steps: [] } });
  assert.deepEqual([s.running, s.result?.ok, s.environments.length], [undefined, true, 1]);
});

test("openDraftPr pushes the branch, opens a draft with gh and returns its link", { skip: process.platform === "win32" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "factory-pr-"));
  const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" });
  mkdirSync(join(dir, "work"));
  git(dir, "init", "-q", "--bare", "origin.git");
  git(join(dir, "work"), "init", "-q", "-b", "wizard/demo");
  git(join(dir, "work"), "commit", "-qm", "init", "--allow-empty");
  git(join(dir, "work"), "remote", "add", "origin", join(dir, "origin.git"));
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin/gh"), `#!/bin/sh\nprintf '%s\\n' "$@" > "${dir}/args"\necho "Creating pull request"\necho https://github.com/o/r/pull/7\n`);
  chmodSync(join(dir, "bin/gh"), 0o755);
  const path = process.env.PATH;
  process.env.PATH = `${join(dir, "bin")}${delimiter}${path}`;
  try {
    assert.equal(await openDraftPr(join(dir, "work"), "wizard/demo", "Demo", "Body"), "https://github.com/o/r/pull/7");
  } finally {
    process.env.PATH = path;
  }
  assert.equal(readFileSync(join(dir, "args"), "utf8"), "pr\ncreate\n--draft\n--head\nwizard/demo\n--title\nDemo\n--body\nBody\n");
  assert.match(git(join(dir, "origin.git"), "branch", "--list"), /wizard\/demo/);
});
