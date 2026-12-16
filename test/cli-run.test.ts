// Feature tests for `factory export-events`, `factory metrics`, `factory health`, `factory integrations new`, `factory follow-up`, `factory deliver` and `factory lessons`: runs the
// CLI as a command in a temp git repo and checks the output, the files it writes and exit codes. Split from cli.test.ts so they run at the same time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { factory, MODULES, repo, ROOT, TRAILER } from "./cli-repo.ts";
import { checkFormat } from "../src/format.ts";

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

test("factory lessons prints repeated mistakes as Markdown for a show-and-tell, and --rules drafts rules from repeated review findings", () => {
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
  for (const s of ["d", "e"]) {
    const findings = [{ severity: "major", file: `src/${s}.ts`, message: "Swallowed error in catch" }];
    writeFileSync(
      join(dir, `.factory/wizard/${s}.jsonl`),
      JSON.stringify({ schema: 1, at, session: s, type: "review.findings", actor: "factory", data: { round: 1, findings } }),
    );
  }
  const rules = factory(dir, "lessons", "--rules");
  assert.equal(rules.code, 0, rules.err);
  assert.match(rules.out, /- id: swallowed-error-in-catch\n/);
  assert.match(factory(repo().dir, "lessons", "--rules").out, /No review finding repeated/);
});

test("factory format checks only the changed files, skips ignored ones, keeps html templates, and --write fixes them", () => {
  const { dir, commit } = repo();
  writeFileSync(join(dir, ".prettierrc.json"), JSON.stringify(JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).prettier));
  writeFileSync(join(dir, ".prettierignore"), "src/big.ts\n");
  commit(`(add): two files${TRAILER}`, {
    "src/a.ts": "export const a   = [1,2];\nexport const t = html`<p>At commit\n  ${a}</p>`;\n",
    "src/big.ts": "export const b   = 1;\n",
    "notes.md": "#  x\n",
  });
  const run = factory(dir, "format", "HEAD~1..HEAD");
  assert.equal(run.code, 1);
  assert.match(run.err, /✗ format: 1 violation\(s\)\n {2}src\/a\.ts \[format\] not formatted/);
  assert.equal(factory(dir, "format", "HEAD~1..HEAD", "--write").code, 0);
  assert.equal(readFileSync(join(dir, "src/a.ts"), "utf8"), "export const a = [1, 2];\nexport const t = html`<p>At commit\n  ${a}</p>`;\n");
  assert.match(factory(dir, "format", "HEAD~1..HEAD").out, /✓ format: no violations/);
});

test("factory format never loads Prettier for a change with no TypeScript or SCSS, and says how to install it when it is missing", async () => {
  const missing = () => Promise.reject(new Error("Cannot find package 'prettier'"));
  assert.deepEqual(await checkFormat(["src/Basket.cs", "notes.md"], ".", false, missing), []);
  const [v] = await checkFormat(["src/Basket.cs", "web/app.ts"], ".", false, missing);
  assert.equal(v.sha, "web/app.ts");
  assert.match(v.detail, /Prettier is not installed; run "npm install --save-dev prettier"/);
});

test("factory health fails new dead-code findings, keeps old ones in the baseline, and only shrinks it", () => {
  const { dir } = repo();
  const run = (...args: string[]) => factory(dir, "health", ...args);
  assert.equal(run().code, 2);
  mkdirSync(join(dir, "factory/health"), { recursive: true });
  writeFileSync(join(dir, "factory/health/tools.yaml"), "tools:\n  - name: vulture\n    run: node tool.mjs\n");
  const found = (...names: string[]) =>
    writeFileSync(
      join(dir, "tool.mjs"),
      `console.log(${JSON.stringify(names.map((n) => `src/a.py:1: unused function '${n}' (60% confidence)`).join("\n"))}); process.exit(3);\n`,
    );
  found("old", "gone");
  const first = run();
  assert.equal(first.code, 1);
  assert.match(first.err, /2 new finding\(s\)[\s\S]*vulture src\/a.py old/);
  assert.match(run("--baseline").out, /baseline has 2 finding\(s\)/);
  found("old", "added");
  const later = run();
  assert.equal(later.code, 1);
  assert.match(later.err, /1 new finding\(s\)[\s\S]*vulture src\/a.py added/);
  assert.match(later.out, /1 old finding\(s\) in the baseline[\s\S]*1 fixed since the baseline/);
  found("old");
  assert.match(run("--baseline").out, /baseline has 1 finding\(s\), 1 fewer/);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "factory/health/baseline.json"), "utf8")), ["vulture:src/a.py:old"]);
  assert.equal(run().code, 0);
});
