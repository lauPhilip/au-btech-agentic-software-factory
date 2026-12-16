// Tests for the gh-aw agent workflows in .github/workflows/factory-*.md: each one checks for factory/STOP before the agent runs,
// gates the run on that check, and its compiled lock file carries the same step. The check's script runs here against a fake GitHub.
// Also: the pre-push hook in .githooks runs the same factory commands as the CI checks job, so a push fails the same way CI would.
// The depends-on workflow, ours and the Copier copy, runs on body edits too, reads only, and runs `factory depends-on`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { parse } from "yaml";

const dir = ".github/workflows";
const flows = readdirSync(dir).filter((f) => /^factory-.*\.md$/.test(f));
const front = (f: string) => parse(/^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(`${dir}/${f}`, "utf8"))?.[1] ?? "");
const stopStep = (f: string) => (front(f).on.steps as { id?: string; with?: { script?: string } }[]).find((s) => s.id === "no_stop");

async function run(script: string, status?: number): Promise<string | undefined> {
  let failed: string | undefined;
  const github = { rest: { repos: { getContent: async () => (status ? Promise.reject(Object.assign(new Error("x"), { status })) : { data: {} }) } } };
  const core = { setFailed: (m: string) => void (failed = m) };
  const body = new Function("github", "core", "context", `return (async () => {\n${script}\n})();`);
  await body(github, core, { repo: { owner: "o", repo: "r" } });
  return failed;
}

test("every agent workflow checks factory/STOP and runs only when it is absent", () => {
  assert.ok(flows.length >= 2);
  for (const f of flows) {
    assert.ok(stopStep(f), f);
    assert.equal(front(f).if, "needs.pre_activation.outputs.no_stop_result == 'success'", f);
    assert.equal(front(f).on.permissions.contents, "read", f);
    const lock = readFileSync(`${dir}/${f.replace(/\.md$/, ".lock.yml")}`, "utf8");
    assert.match(lock, /no_stop_result: \$\{\{ steps\.no_stop\.outcome \}\}/, f);
    assert.match(lock, /needs\.pre_activation\.outputs\.no_stop_result == 'success'/, f);
  }
});

test("the stop check passes without the file and fails with it or on another error", async () => {
  const script = stopStep(flows[0])!.with!.script!;
  assert.equal(await run(script, 404), undefined);
  assert.match((await run(script)) ?? "", /factory\/STOP is on the default branch/);
  await assert.rejects(run(script, 403));
});

test("the pre-push hook runs the same rule, format and dead-code commands as CI, and npm run hooks turns it on", () => {
  const ci = parse(readFileSync(`${dir}/ci.yml`, "utf8")).jobs.checks.steps as { run?: string }[];
  const command = (run: string) => /src\/cli\.ts (check all|format|health)/.exec(run)?.[1];
  const fromCi = ci.flatMap((s) => (s.run && command(s.run) ? [command(s.run)] : []));
  const hook = readFileSync(".githooks/pre-push", "utf8");
  const fromHook = [...hook.matchAll(/src\/cli\.ts (check all|format|health)/g)].map((m) => m[1]);
  assert.deepEqual(fromHook, fromCi);
  assert.match(hook, /^#!\/bin\/sh/);
  assert.equal(JSON.parse(readFileSync("package.json", "utf8")).scripts.hooks, "git config core.hooksPath .githooks");
  assert.ok(parse(readFileSync("copier.yml", "utf8"))._exclude.includes(".githooks"));
});

test("the depends-on workflow runs on body edits with read-only rights, in our repo and in the Copier copy", () => {
  const ours = parse(readFileSync(`${dir}/merge-order.yml`, "utf8"));
  const copy = parse(readFileSync(`${dir}/depends-on.yml.jinja`, "utf8").replace(/\{%-? (end)?raw %\}\n?/g, ""));
  for (const flow of [ours, copy]) {
    assert.deepEqual(flow.on.pull_request.types, ["opened", "edited", "synchronize", "reopened"]);
    assert.deepEqual(flow.permissions, { contents: "read", "pull-requests": "read" });
    assert.equal(flow.jobs["depends-on"].steps.at(-1).env.GH_TOKEN, "${{ secrets.DEPENDS_ON_TOKEN || github.token }}");
  }
  assert.equal(ours.jobs["depends-on"].steps.at(-1).run, "npx tsx src/cli.ts depends-on");
  assert.equal(copy.jobs["depends-on"].steps.at(-1).run, "npm run factory -- depends-on");
  assert.match(readFileSync("copier.yml", "utf8"), /^ {2}- \.github\/workflows\/merge-order\.yml$/m);
});
