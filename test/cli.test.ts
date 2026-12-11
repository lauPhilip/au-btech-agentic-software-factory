// Feature tests for the factory CLI: runs `factory check` (writing included), `factory decisions`, `factory manifest`, `factory export-events`, `factory metrics`, `factory follow-up`, `factory deliver` and `factory signals` as a command in a temp git repo, the way CI and people
// use it, and checks the output and exit codes. Also unit tests for the signals logic behind `factory signals pull`. A new file because no existing test runs src/cli.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { promisify } from "node:util";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { alertsUrl, toSignals } from "../integrations/signals/src/server.mts";
import { issueFor, marker, pullSignals, type Issue, type Signal } from "../src/signals.ts";
import { ease, prose, syllables } from "../src/checks/writing.ts";

const ROOT = resolve(import.meta.dirname, "..");
const CLI = join(ROOT, "src/cli.ts");
const TSX = import.meta.resolve("tsx");
const MODULES = fileURLToPath(new URL("../..", TSX));
const TRAILER = "\n\nCo-authored-by: Ada <ada@example.org>";

function repo(): { dir: string; commit: (message: string, files: Record<string, string>, author?: string) => void } {
  const dir = mkdtempSync(join(tmpdir(), "factory-cli-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  const write = (files: Record<string, string>) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
  };
  const commit = (message: string, files: Record<string, string>, author = "Ada") => {
    write(files);
    git("add", ".");
    git("-c", `user.name=${author}`, "-c", "user.email=ada@example.org", "commit", "-qm", message);
  };
  git("init", "-q", "-b", "main");
  git("config", "core.autocrlf", "false");
  for (const file of ["factory/autonomy.yaml", "factory/autonomy.schema.json", "factory/project.schema.json", "factory/projects/factory/project.yaml", "factory/projects/factory/context.md", "factory/delivery.yaml", "factory/delivery.schema.json"]) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    copyFileSync(join(ROOT, file), join(dir, file));
  }
  commit("start", { ".gitignore": ".factory/\n" });
  return { dir, commit };
}

function factory(dir: string, ...args: string[]): { code: number | null; out: string; err: string } {
  return factoryAs(undefined, dir, ...args);
}

function factoryAs(opener: string | undefined, dir: string, ...args: string[]): { code: number | null; out: string; err: string } {
  const env = { ...process.env, PR_OPENER: opener ?? "" };
  const run = spawnSync(process.execPath, ["--import", TSX, CLI, ...args], { cwd: dir, encoding: "utf8", env });
  return { code: run.status, out: run.stdout, err: run.stderr };
}

test("factory check all passes a commit that follows every rule", () => {
  const { dir, commit } = repo();
  commit(`(add): two files${TRAILER}`, { "src/a.ts": "export const a = 1;\n", "src/b.ts": "export const b = 2;\n" });
  const run = factory(dir, "check", "all", "HEAD~1..HEAD");
  assert.equal(run.code, 0, run.err);
  for (const name of ["commits", "pr-size", "files", "writing", "autonomy", "connectors", "projects", "delivery", "decisions"]) assert.match(run.out, new RegExp(`✓ ${name}: no violations`));
});

test("factory check fails with the broken rules and their commit", () => {
  const { dir, commit } = repo();
  commit("one file, no tag", { "src/a.ts": "export const a = 1;\n" });
  const run = factory(dir, "check", "commits", "HEAD~1..HEAD");
  assert.equal(run.code, 1);
  assert.match(run.err, /✗ commits: 3 violation\(s\)/);
  for (const rule of ["files-per-commit", "tag-prefix", "co-author"]) assert.match(run.err, new RegExp(`\\[${rule}\\]`));

  commit(`(fix): break the map${TRAILER}`, { "factory/autonomy.yaml": "version: 1\nzones: nope\n", "README.md": "# x\n" });
  const map = factory(dir, "check", "autonomy");
  assert.equal(map.code, 1);
  assert.match(map.err, /\[autonomy-schema\]/);

  const decision = (n: string, extra = "") => `---\nid: ADR-${n}\ntitle: "T"\nstatus: accepted\ndate: 2026-12-10\ndecision-makers: ["@ada"]\n${extra}---\n# ${n}\n`;
  commit(`(add): two decisions${TRAILER}`, { "factory/decisions/0001-a.md": decision("0001"), "factory/decisions/0002-b.md": decision("0002", "supersedes: [ADR-0001]\n") });
  const links = factory(dir, "check", "decisions");
  assert.equal(links.code, 1);
  assert.match(links.err, /0002-b\.md \[decision-link\] ADR-0001 must have status superseded/);
  const manifest = factory(dir, "manifest");
  assert.equal(manifest.code, 0, manifest.err);
  assert.match(manifest.out, /10\/10 Decisions|5\/10 Decisions/);
  assert.equal(JSON.parse(readFileSync(join(dir, ".factory/manifest.json"), "utf8")).kind, "FactoryManifest");
  const index = factory(dir, "decisions");
  assert.equal(index.code, 0, index.err);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, ".factory/decisions.json"), "utf8")).map((d: { id: string }) => d.id), ["ADR-0001", "ADR-0002"]);
});

test("factory init fills in the Copier owner and level, and says when it has no answers", () => {
  const { dir } = repo();
  assert.equal(factory(dir, "init").code, 1);
  mkdirSync(join(dir, ".github"), { recursive: true });
  writeFileSync(join(dir, ".github/CODEOWNERS"), readFileSync(join(ROOT, ".github/CODEOWNERS"), "utf8").replace(/\r?\n/g, "\r\n"));
  writeFileSync(join(dir, ".copier-answers.yml"), "owner: '@acme/platform'\nstarting_level: 2\n");
  const run = factory(dir, "init");
  assert.equal(run.code, 0, run.err);
  assert.match(run.out, /✓ init: updated .github\/CODEOWNERS and factory\/autonomy.yaml/);
  const owners = readFileSync(join(dir, ".github/CODEOWNERS"), "utf8");
  assert.match(owners, /^\*\s+@acme\/platform\r$/m);
  assert.ok(!/[^\r]\n/.test(owners), "keeps Windows line endings");
  assert.match(readFileSync(join(dir, "factory/autonomy.yaml"), "utf8"), /^default_level: 2$/m);
  assert.equal(factory(dir, "check", "autonomy").code, 0);
  assert.match(factory(dir, "init").out, /nothing to change/);
});

test("factory check files covers C# and Python, and follows factory/files.yaml", () => {
  const { dir, commit } = repo();
  const order = "// Orders.\nnamespace Shop;\npublic class Order {}\n";
  commit(`(add): order and job${TRAILER}`, { "src/Order.cs": order, "jobs/run.py": '"""Nightly job."""\nimport os\n' });
  assert.equal(factory(dir, "check", "files", "HEAD~1..HEAD").code, 0);
  commit(`(fix): order${TRAILER}`, { "src/Order.cs": `${order}// TODO later\n`, "jobs/run.py": 'import os\n\ndef run():\n    """Run it."""\n' });
  const run = factory(dir, "check", "files", "HEAD~1..HEAD");
  assert.equal(run.code, 1);
  assert.match(run.err, /src\/Order.cs \[comment-placement\] line 4/);
  assert.match(run.err, /jobs\/run.py \[comment-placement\] line 4/);
  writeFileSync(join(dir, "factory/files.yaml"), "languages:\n  c: [\".ts\"]\n");
  assert.equal(factory(dir, "check", "files", "HEAD~1..HEAD").code, 0);
  writeFileSync(join(dir, "factory/files.yaml"), "languages:\n  lisp: [\".el\"]\n");
  assert.match(factory(dir, "check", "files", "HEAD~1..HEAD").err, /\[files-config\] unknown comment style "lisp"/);
});

test("factory check writing scores plain English and flags new long sentences, but not code, tables or old lines", () => {
  assert.deepEqual(["cat", "table", "readable", "the"].map(syllables), [1, 2, 3, 1]);
  assert.deepEqual(prose("# Title\n\n<!-- a\nlong note -->Run it. Then stop.\n\n```\nlong code line here\n```\n| a | b |\n- [Docs](https://x.org) help."), ["Run it.", "Then stop.", "Docs help."]);
  assert.ok(ease(["The cat sat on the mat."]) > 100 && ease(["Organisational capability reconfiguration necessitates institutionalised deliberation."]) < 0);
  const { dir, commit } = repo();
  const long = "This sentence has far too many words in it because it keeps going on and on about one small thing without a stop.";
  commit(`(docs): guide${TRAILER}`, { "docs/guide.md": `# Guide\n\n${long}\n`, "docs/b.md": "Short words read well.\n" });
  const run = factory(dir, "check", "writing", "HEAD~1..HEAD");
  assert.equal(run.code, 1);
  assert.match(run.err, /docs\/guide.md \[sentence-length\] 23 words, max 20/);
  commit(`(docs): add a line${TRAILER}`, { "docs/guide.md": `# Guide\n\n${long}\n\nRead it twice.\n`, "docs/b.md": "Short words read well. Keep them.\n" });
  assert.equal(factory(dir, "check", "writing", "HEAD~1..HEAD").code, 0);
  commit(`(docs): hard words${TRAILER}`, { "docs/b.md": "Institutionalised reconfiguration necessitates deliberation.\n", "docs/c.md": "Fine.\n" });
  assert.match(factory(dir, "check", "writing", "HEAD~1..HEAD").err, /docs\/b.md \[reading-ease\] Flesch Reading Ease is -?\d+/);
});

test("factory check exempts a bot commit only on a PR the bot opened", () => {
  const { dir, commit } = repo();
  commit("(chore): bump x", { "package.json": "{}\n" }, "dependabot[bot]");
  assert.equal(factoryAs("dependabot[bot]", dir, "check", "commits", "HEAD~1..HEAD").code, 0);
  for (const opener of ["lauPhilip", undefined]) {
    const run = factoryAs(opener, dir, "check", "commits", "HEAD~1..HEAD");
    assert.equal(run.code, 1, String(opener));
    assert.match(run.err, /\[co-author\]/);
  }
});

test("factory check passes an adopter's Copier setup commit, however many files it adds", () => {
  const { dir, commit } = repo();
  const files = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`rules/r${i}.md`, "# rule\n"]));
  commit(`(add): factory setup${TRAILER}`, { ...files, ".copier-answers.yml": "owner: '@acme'\n" });
  const run = factory(dir, "check", "all", "HEAD~1..HEAD");
  assert.equal(run.code, 0, run.err);
  commit(`(add): too many${TRAILER}`, { "a.md": "a\n", "b.md": "b\n", "c.md": "c\n", "d.md": "d\n" });
  assert.match(factory(dir, "check", "commits", "HEAD~1..HEAD").err, /\[files-per-commit\]/);
});

test("factory shows usage and exits 2 for an unknown command", () => {
  const { dir } = repo();
  const run = factory(dir, "check", "nope");
  assert.equal(run.code, 2);
  assert.match(run.err, /Usage: factory check </);
});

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
  writeFileSync(join(dir, ".factory/wizard/t1.jsonl"), [line("session.started", {}), line("agent.usage", { seconds: 120, tokens: { total: 4000 } }), line("checks", { ok: false })].join("\n"));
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
  assert.match(run.out, /↩ commit [0-9a-f]{7} reverts [0-9a-f]{7} \(zone tooling, level 2\)/);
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

test("factory signals pull lists firing alerts from a local Alertmanager through the signals connector", async () => {
  const { dir } = repo();
  cpSync(join(ROOT, "integrations"), join(dir, "integrations"), { recursive: true });
  symlinkSync(MODULES, join(dir, "node_modules"), "junction");
  const alerts = [{ fingerprint: "f1", startsAt: "2030-01-01T10:00:00Z", labels: { alertname: "Down", severity: "page", environment: "staging" }, status: { state: "active" } }];
  const server = createServer((req, res) => res.writeHead(req.url?.startsWith("/api/v2/alerts?active=true") ? 200 : 404).end(JSON.stringify(alerts)));
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const { port } = server.address() as { port: number };
  const yaml = join(dir, "integrations/signals/connector.yaml");
  writeFileSync(yaml, readFileSync(yaml, "utf8").replace("https://alertmanager.example.com", `http://127.0.0.1:${port}`));
  const run = (...args: string[]) => promisify(execFile)(process.execPath, ["--import", TSX, CLI, ...args], { cwd: dir, encoding: "utf8" });
  try {
    const verify = await run("integrations", "verify", "signals");
    assert.match(verify.stdout, /✓ contract signals: no violations/);
    const pull = await run("signals", "pull", "--dry-run");
    assert.match(pull.stdout, /• Signal: Down \(page\) \[f1\]\n✓ 1 firing alert\(s\); dry run, no issues opened/);
  } finally {
    server.close();
  }
});

const alert = (fingerprint: string, labels: Record<string, string>, state = "active") => ({
  fingerprint,
  startsAt: "2030-01-01T10:00:00Z",
  labels: { alertname: "HighErrorRate", severity: "critical", ...labels },
  annotations: { summary: "5xx above 5%", description: "customer 4711 Jane Doe failed checkout" },
  status: { state },
});

test("alerts become signals with only the allow-listed fields", () => {
  const [s, ...rest] = toSignals([alert("a1", { environment: "staging", customer: "4711", instance: "10.0.0.7" }), alert("a2", {}, "suppressed")]);
  assert.equal(rest.length, 0);
  assert.deepEqual(s, { fingerprint: "a1", name: "HighErrorRate", severity: "critical", summary: "5xx above 5%", startsAt: "2030-01-01T10:00:00Z", labels: { environment: "staging" } });
  assert.ok(!JSON.stringify(s).includes("Jane"));
  assert.equal(alertsUrl("https://am.example.com/").toString(), "https://am.example.com/api/v2/alerts?active=true&silenced=false&inhibited=false");
});

test("an issue names the alert, its labels and the last deploy to its environment", () => {
  const [s] = toSignals([alert("a1", { environment: "staging", service: "shop" })]) as Signal[];
  const issue = issueFor(s, { staging: { current: "0123456789abcdef", at: "2030-01-01T09:00:00Z" } });
  assert.equal(issue.title, "Signal: HighErrorRate (critical)");
  assert.deepEqual(issue.labels, ["signal"]);
  assert.match(issue.body, /Last deploy to staging:\*\* 0123456 at 2030-01-01T09:00:00Z/);
  assert.match(issue.body, /Labels:\*\* environment=staging, service=shop/);
  assert.ok(issue.body.endsWith(marker("a1")));
  assert.match(issueFor({ ...s, labels: { env: "prod" } }, {}).body, /Last deploy to prod:\*\* none recorded/);
});

test("pull opens one issue per new fingerprint and skips ones that already have an open issue", () => {
  const made: Issue[] = [];
  const gh = { openBodies: () => [`old\n${marker("a1")}`], create: (i: Issue) => (made.push(i), `https://github.com/o/r/issues/${made.length}`) };
  const signals = toSignals([alert("a1", {}), alert("a2", {}), alert("a2", {})]) as Signal[];
  assert.deepEqual(pullSignals(signals, {}, gh), { opened: ["https://github.com/o/r/issues/1"], skipped: ["a1", "a2"] });
  assert.equal(made.length, 1);
  assert.ok(made[0].body.includes(marker("a2")));
});
