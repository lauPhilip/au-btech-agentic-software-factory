// Unit tests for steps 4 to 6 of the Wizard's setup page: the run log and Try again point (wizard/ui/setup-run.ts), the template answers,
// the summary of added files and zones, the git name and email it suggests, and the commit handler (wizard/server/setup-run.ts).
// git and gh are fakes that record their calls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { failedAt, logLines, NO_RUN, reduceRun, type RunState } from "../wizard/ui/setup-run.ts";
import { answersFor, identity, PR_BODY, registerSetupRun, summary } from "../wizard/server/setup-run.ts";
import { Hub, type DeskEvent } from "../wizard/server/hub.ts";
import type { Run } from "../src/setup/steps.ts";

const PLAN = [
  { id: "branch", title: "Make a branch" },
  { id: "copy", title: "Copy the factory" },
  { id: "check", title: "Run the checks" },
];

test("the run log shows done, failed, skipped and running steps, and Try again starts at the failed one", () => {
  let r: RunState = reduceRun(NO_RUN, { type: "setup.plan", data: PLAN });
  assert.ok(r.running);
  assert.deepEqual(logLines(r), ["▶ Make a branch ...", "  Copy the factory", "  Run the checks"]);
  r = reduceRun(r, { type: "setup.step", data: { id: "branch", ok: true, skipped: true, log: [] } });
  r = reduceRun(r, { type: "setup.step", data: { id: "copy", ok: false, log: ["copier: no such tag"] } });
  r = reduceRun(r, { type: "setup.done", data: false });
  assert.deepEqual(logLines(r), ["✓ Make a branch (skipped)", "✗ Copy the factory", "    copier: no such tag", "  Run the checks"]);
  assert.equal(failedAt(r), 1);
  assert.ok(!r.running && !r.done);
  r = reduceRun(r, { type: "setup.step", data: { id: "copy", ok: true, log: [] } });
  assert.equal(r.results.length, 2);
  assert.equal(failedAt(r), undefined);
  assert.equal(reduceRun(r, { type: "setup.agent", data: "claude" }).agent, "claude");
  assert.equal(reduceRun(r, { type: "error", data: "x" }).running, false);
  assert.deepEqual(reduceRun(r, { type: "setup.undone", data: "/x" }), NO_RUN);
});

test("the setup uses this Wizard's version tag unless a test points the template elsewhere", () => {
  const req = { dir: "/r", answers: { organisation: "Acme", owner: "@ada", mode: "manual" as const }, project: { name: "shop", agent: "" } };
  assert.deepEqual(answersFor(req, "0.2.0", {}), { organisation: "Acme", owner: "@ada", mode: "manual", ref: "v0.2.0" });
  const other = answersFor(req, "0.2.0", { FACTORY_WIZARD_TEMPLATE: "/t", FACTORY_WIZARD_TEMPLATE_REF: "HEAD" });
  assert.equal(other.ref, "HEAD");
  assert.equal(other.template, "/t");
});

test("the summary lists the added files and the zones with their owners", () => {
  const dir = mkdtempSync(join(tmpdir(), "setup-run-"));
  mkdirSync(join(dir, "factory"));
  writeFileSync(join(dir, "factory", "autonomy.yaml"), "zones:\n  - name: payments\n    paths: [src/pay/**]\n    mode: manual\n    owner: '@ada'\n");
  const got = summary(dir, "?? AGENTS.md\n?? factory/autonomy.yaml\n");
  assert.deepEqual(got.files, ["AGENTS.md", "factory/autonomy.yaml"]);
  assert.deepEqual(got.zones, [{ name: "payments", mode: "manual", owner: "@ada", paths: ["src/pay/**"] }]);
});

test("Commit needs your git name, saves the one you give, commits with you as co-author, and with a pull request pushes and opens a draft", async () => {
  const calls: string[] = [];
  let named = false;
  const run: Run = (cmd, args) => {
    calls.push([cmd, ...args].join(" "));
    if (args[0] === "config") return Promise.resolve({ code: 0, out: named ? (args[1] === "user.name" ? "Ada\n" : "ada@acme.dk\n") : "" });
    if (cmd === "gh" && args[0] === "api") return Promise.resolve({ code: 0, out: "ada\t42\tAda L\n" });
    if (cmd === "gh") return Promise.resolve({ code: 0, out: "https://github.com/acme/shop/pull/7\n" });
    return Promise.resolve({ code: 0, out: "" });
  };
  const hub = new Hub(() => ({ type: "hello" }));
  registerSetupRun(hub, { run, version: "0.2.0", ready: () => undefined });
  const got: DeskEvent[] = [];
  const client = hub.attach((e) => got.push(e));
  const answer = async () => {
    for (let i = 0; i < 20 && got.length < 2; i++) await new Promise((r) => setTimeout(r, 5));
    return got.splice(1).at(-1);
  };
  client.receive({ type: "setup.commit", data: { dir: "/r", pr: false } });
  assert.match(String((await answer())?.data), /git does not know your name/);
  assert.deepEqual(await identity("/r", run), { name: "Ada L", email: "42+ada@users.noreply.github.com", known: false });
  client.receive({ type: "setup.commit", data: { dir: "/r", pr: false, who: { name: "Ada L", email: "42+ada@users.noreply.github.com" } } });
  assert.deepEqual(await answer(), { type: "setup.committed", data: "Committed on factory-setup." });
  assert.ok(calls.includes("git config --global user.email 42+ada@users.noreply.github.com"));
  assert.ok(calls.some((c) => c.includes("Co-authored-by: Ada L <42+ada@users.noreply.github.com>")));
  named = true;
  assert.equal((await identity("/r", run)).known, true);
  client.receive({ type: "setup.commit", data: { dir: "/r", pr: false } });
  assert.deepEqual(await answer(), { type: "setup.committed", data: "Committed on factory-setup." });
  assert.ok(calls.some((c) => c.includes("Co-authored-by: Ada <ada@acme.dk>")));
  client.receive({ type: "setup.commit", data: { dir: "/r", pr: true } });
  assert.deepEqual(await answer(), { type: "setup.committed", data: "https://github.com/acme/shop/pull/7" });
  assert.ok(calls.includes("git push -u origin factory-setup"));
  assert.ok(calls.some((c) => c.startsWith("gh pr create --draft") && c.includes(PR_BODY)));
});
