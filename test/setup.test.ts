// Unit tests for the setup steps (src/setup/steps.ts) and the `factory setup` flags (src/setup/cli.ts). git runs for real in a temp repo;
// uvx and npm are fakes that record their calls, so these tests need no network. The real Copier run is in test/feature/copier.feature.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { BRANCH, checkAnswers, PACKAGE, realRun, runSetup, setupSteps, undoSetup, type Answers, type Context, type Run } from "../src/setup/steps.ts";
import { ownVersion, readAnswers } from "../src/setup/cli.ts";

const ANSWERS: Answers = { organisation: "Acme Corp", owner: "@acme-lead", mode: "manual", ref: "v9.9.9" };

function repo(files: Record<string, string> = { "README.md": "# Shop\n" }): string {
  const dir = mkdtempSync(join(tmpdir(), "factory-setup-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
  execFileSync("git", ["add", "."], { cwd: dir });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "init", "--allow-empty"], { cwd: dir });
  return dir;
}

function fake(answers: Record<string, number> = {}): { run: Run; calls: string[] } {
  const calls: string[] = [];
  const run: Run = (command, args, cwd) => {
    if (command === "git") return realRun(command, args, cwd);
    calls.push([command, ...args].join(" "));
    return Promise.resolve({ code: answers[command] ?? 0, out: `${command} said hello\n` });
  };
  return { run, calls };
}

const ctx = (dir: string, run: Run): Context => ({ dir, answers: ANSWERS, run, factory: ["factory"] });
const step = (id: string) => setupSteps().find((s) => s.id === id)!;
const branchOf = (dir: string) => execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: dir, encoding: "utf8" }).trim();

test("checkAnswers wants an organisation, an @ owner, a known mode and a version", () => {
  assert.equal(checkAnswers(ANSWERS), undefined);
  assert.equal(checkAnswers({ ...ANSWERS, owner: "@acme/platform" }), undefined);
  assert.match(checkAnswers({ ...ANSWERS, organisation: " " })!, /organisation/);
  assert.match(checkAnswers({ ...ANSWERS, owner: "acme" })!, /starts with @/);
  assert.match(checkAnswers({ ...ANSWERS, mode: "fast" as "auto" })!, /manual or auto/);
  assert.match(checkAnswers({ ...ANSWERS, ref: "" })!, /version/);
});

test("the branch step makes factory-setup from a clean repo, and is fine to run again", async () => {
  const dir = repo();
  const { run } = fake();
  const first = await step("branch").run(ctx(dir, run));
  assert.ok(first.ok, first.log.join());
  assert.equal(branchOf(dir), BRANCH);
  assert.deepEqual((await step("branch").run(ctx(dir, run))).log, [`Already on ${BRANCH}.`]);
});

test("the branch step stops on a folder that is not a repo, unsaved changes, or a factory already there", async () => {
  const { run } = fake();
  const bare = mkdtempSync(join(tmpdir(), "factory-setup-bare-"));
  assert.match((await step("branch").run(ctx(bare, run))).log[0], /not a git repo/);
  const dirty = repo();
  writeFileSync(join(dirty, "new.txt"), "x");
  assert.match((await step("branch").run(ctx(dirty, run))).log[0], /unsaved changes/);
  const done = repo({ "factory/x.yaml": "a: 1\n" });
  assert.match((await step("branch").run(ctx(done, run))).log[0], /already has a factory/);
  assert.equal(branchOf(done), "main");
});

test("the copy step runs Copier through uvx with the answers and no prompts, and says when uv is missing", async () => {
  const dir = repo();
  const { run, calls } = fake();
  assert.ok((await step("copy").run(ctx(dir, run))).ok);
  assert.equal(
    calls[0],
    "uvx --from copier==9.19.1 copier copy --defaults --overwrite --quiet --vcs-ref v9.9.9 --data organisation=Acme Corp --data owner=@acme-lead --data starting_mode=manual gh:lauPhilip/au-btech-agentic-software-factory .",
  );
  const missing = await step("copy").run(ctx(dir, fake({ uvx: 127 }).run));
  assert.deepEqual([missing.ok, missing.log[0]], [false, "uv is not installed. Install it on the Tools step, then try again."]);
});

test("the cli step adds the factory CLI only to a repo with a package.json", async () => {
  const plain = fake();
  const skipped = await step("cli").run(ctx(repo(), plain.run));
  assert.deepEqual([skipped.ok, skipped.skipped, plain.calls.length], [true, true, 0]);
  const node = fake();
  assert.ok((await step("cli").run(ctx(repo({ "package.json": "{}" }), node.run))).ok);
  assert.deepEqual(node.calls, [`npm install --save-dev --no-audit --no-fund ${PACKAGE}#v9.9.9`, "npm pkg set scripts.factory=factory"]);
  const failed = await step("cli").run(ctx(repo({ "package.json": "{}" }), fake({ npm: 1 }).run));
  assert.deepEqual(failed.log, ["npm said hello", "npm could not add the factory CLI."]);
});

test("runSetup stops at the first failed step and can start again from it; undo puts the repo back", async () => {
  const dir = repo();
  const seen: string[] = [];
  const results = await runSetup(ctx(dir, fake({ uvx: 1 }).run), setupSteps(), 0, (r) => seen.push(`${r.id}:${r.ok}`));
  assert.deepEqual(seen, ["branch:true", "copy:false"]);
  assert.equal(results.length, 2);
  writeFileSync(join(dir, "AGENTS.md"), "# Agents\n");
  const again = await runSetup(ctx(dir, fake({ uvx: 1 }).run), setupSteps(), 1);
  assert.deepEqual(
    again.map((r) => r.id),
    ["copy"],
  );
  assert.equal(await undoSetup(dir, "main", realRun), undefined);
  assert.equal(branchOf(dir), "main");
  assert.ok(!existsSync(join(dir, "AGENTS.md")));
  assert.equal(execFileSync("git", ["branch", "--list", BRANCH], { cwd: dir, encoding: "utf8" }), "");
});

test("factory setup flags default to manual and the tag of the CLI's own version", () => {
  const version = JSON.parse(readFileSync(join(import.meta.dirname, "../package.json"), "utf8")).version;
  assert.equal(ownVersion(), version);
  assert.deepEqual(readAnswers(["setup", "--organisation", "Acme", "--owner", "@a"], "1.2.3"), {
    organisation: "Acme",
    owner: "@a",
    mode: "manual",
    ref: "v1.2.3",
  });
  assert.deepEqual(readAnswers(["setup", "--mode", "auto", "--ref", "HEAD", "--template", "/t"], "1.2.3"), {
    organisation: "",
    owner: "",
    mode: "auto",
    ref: "HEAD",
    template: "/t",
  });
});
