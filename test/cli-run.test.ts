// Feature tests for `factory export-events`, `factory metrics`, `factory integrations new`, `factory follow-up`, `factory deliver` and `factory lessons`: runs the
// CLI as a command in a temp git repo and checks the output, the files it writes and exit codes. Split from cli.test.ts so they run at the same time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { factory, MODULES, repo, ROOT, TRAILER } from "./cli-repo.ts";

test("factory export-events writes the CSV and OCEL files", () => {
  const { dir } = repo();
  const run = factory(dir, "export-events");
  assert.equal(run.code, 0, run.err);
  assert.match(run.out, /✓ \d+ events written/);
  assert.ok(existsSync(join(dir, ".factory/export/events.csv")));
  assert.ok(existsSync(join(dir, ".factory/export/events.ocel.json")));
});

test("factory metrics reads the Wizard log and git, as text or JSON", () => {
  const { dir } = repo();
  mkdirSync(join(dir, ".factory/wizard"), { recursive: true });
  const line = (type: string, data: unknown) => JSON.stringify({ schema: 1, at: "2030-01-01T00:00:00Z", session: "t1", type, actor: "wizard", data });
  writeFileSync(
    join(dir, ".factory/wizard/t1.jsonl"),
    [line("session.started", {}), line("agent.usage", { seconds: 120, tokens: { total: 4000 } }), line("checks", { ok: false })].join("\n"),
  );
  const run = factory(dir, "metrics");
  assert.equal(run.code, 0, run.err);
  assert.match(run.out, /Factory metrics from 1 Wizard threads/);
  assert.match(run.out, /Check failure rate\s+100%/);
  assert.match(run.out, /Tokens per thread\s+4000/);
  const json = JSON.parse(factory(dir, "metrics", "--json").out);
  assert.equal(json.threads, 1);
});

test("factory integrations new makes a TypeScript connector that passes its own contract check", () => {
  const { dir } = repo();
  cpSync(join(ROOT, "integrations"), join(dir, "integrations"), { recursive: true });
  symlinkSync(MODULES, join(dir, "node_modules"), "junction");
  const made = factory(dir, "integrations", "new", "sap-orders");
  assert.equal(made.code, 0, made.err);
  assert.match(made.out, /✓ sap-orders: made integrations\/sap-orders\//);
  assert.equal(factory(dir, "check", "connectors").code, 0);
  const verify = factory(dir, "integrations", "verify", "sap-orders");
  assert.equal(verify.code, 0, verify.err);
  assert.match(verify.out, /✓ contract sap-orders: no violations/);
  assert.match(factory(dir, "integrations", "new", "sap-orders").err, /already exists/);
});

test("factory follow-up lists reverts with their zone, and the export counts them", () => {
  const { dir, commit } = repo();
  commit(`(add): two files${TRAILER}`, { "src/a.ts": "export const a = 1;\n", "src/b.ts": "export const b = 2;\n" });
  execFileSync("git", ["-C", dir, "-c", "user.name=Ada", "-c", "user.email=ada@example.org", "revert", "--no-edit", "HEAD"]);
  const run = factory(dir, "follow-up", "--no-github");
  assert.equal(run.code, 0, run.err);
  assert.match(run.out, /↩ commit [0-9a-f]{7} reverts [0-9a-f]{7} \(zone tooling, auto\)/);
  assert.match(run.out, /✓ 1 revert\(s\); skipped GitHub/);
  assert.equal(factory(dir, "export-events").code, 0);
  assert.match(readFileSync(join(dir, ".factory/export/events.csv"), "utf8"), /change\.reverted,human/);
});

test("factory deliver runs the example commands, records the commit, and refuses work that is not merged", () => {
  const { dir, commit } = repo();
  const run = factory(dir, "deliver", "staging");
  assert.equal(run.code, 0, run.err);
  for (const step of ["before: echo build", "deploy: echo deploy", "smoke: echo smoke check staging"]) assert.match(run.out, new RegExp(`✓ ${step}`));
  assert.match(run.out, /✓ deliver staging at [0-9a-f]{7}/);
  const log = readFileSync(join(dir, ".factory/wizard/deliver-staging.jsonl"), "utf8");
  assert.match(log, /"type":"deploy.started".*\n.*"type":"deploy.finished".*"ok":true/);
  const [record] = readdirSync(join(dir, ".factory/deploys"));
  assert.match(record, /-staging-deploy-[0-9a-f]{7}\.json$/);
  assert.match(factory(dir, "deliver", "staging", "--rollback").err, /nothing to roll back to/);
  execFileSync("git", ["-C", dir, "checkout", "-q", "-b", "side"]);
  commit(`(add): side work${TRAILER}`, { "docs/a.md": "a\n", "docs/b.md": "b\n" });
  const side = factory(dir, "deliver", "staging", "HEAD");
  assert.equal(side.code, 1);
  assert.match(side.err, /not on main; only merged work is deployed/);
  writeFileSync(join(dir, "factory/delivery.yaml"), "version: 1\nenvironments: []\n");
  assert.match(factory(dir, "check", "delivery").err, /\[delivery-schema\]/);
});

test("factory lessons prints repeated mistakes as Markdown for a show-and-tell", () => {
  const { dir } = repo();
  mkdirSync(join(dir, ".factory/wizard"), { recursive: true });
  const at = new Date().toISOString();
  for (const s of ["a", "b", "c"]) {
    const result = { name: "types", ok: false, details: [`src/${s}.ts:4:2 - error TS2322: Type 'string' is not assignable to type 'number'.`] };
    writeFileSync(
      join(dir, `.factory/wizard/${s}.jsonl`),
      JSON.stringify({ schema: 1, at, session: s, type: "checks", actor: "gate", data: { ok: false, results: [result] } }),
    );
  }
  const run = factory(dir, "lessons", "--days", "7");
  assert.equal(run.code, 0, run.err);
  assert.match(run.out, /^# Lessons from the last 7 days/);
  assert.match(run.out, /## Check "types" failed in 3 threads/);
  assert.match(run.out, /- Mistake: `<file> - error TS#: Type … is not assignable to type …\.`/);
  assert.match(run.out, /- Threads: a, b, c/);
  assert.match(factory(repo().dir, "lessons").out, /Nothing to share this time\./);
});

test("factory format checks only the changed files, skips ignored ones, and --write fixes them", () => {
  const { dir, commit } = repo();
  writeFileSync(join(dir, ".prettierrc.json"), '{ "printWidth": 160 }\n');
  writeFileSync(join(dir, ".prettierignore"), "src/big.ts\n");
  commit(`(add): two files${TRAILER}`, { "src/a.ts": "export const a   = [1,2];\n", "src/big.ts": "export const b   = 1;\n", "notes.md": "#  x\n" });
  const run = factory(dir, "format", "HEAD~1..HEAD");
  assert.equal(run.code, 1);
  assert.match(run.err, /✗ format: 1 violation\(s\)\n {2}src\/a\.ts \[format\] not formatted/);
  assert.equal(factory(dir, "format", "HEAD~1..HEAD", "--write").code, 0);
  assert.equal(readFileSync(join(dir, "src/a.ts"), "utf8"), "export const a = [1, 2];\n");
  assert.match(factory(dir, "format", "HEAD~1..HEAD").out, /✓ format: no violations/);
});
