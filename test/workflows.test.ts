// Tests for the gh-aw agent workflows in .github/workflows/factory-*.md: each one checks for factory/STOP before the agent runs,
// gates the run on that check, and its compiled lock file carries the same step. The check's script runs here against a fake GitHub.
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
