// Feature tests for `factory check` (writing, health and conventions included), `factory init`, `factory readiness` and the usage text: runs the CLI as a command in a temp git repo, the way CI and people
// use it, and checks the output and exit codes. More CLI tests are in cli-run.test.ts and cli-signals.test.ts, so the three files run at the same time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { factory, factoryAs, repo, ROOT, TRAILER } from "./cli-repo.ts";
import { ease, prose, syllables } from "../src/checks/writing.ts";

test("factory check all passes a commit that follows every rule", () => {
  const { dir, commit } = repo();
  commit(`(add): two files${TRAILER}`, { "src/a.ts": "export const a = 1;\n", "src/b.ts": "export const b = 2;\n" });
  const run = factory(dir, "check", "all", "HEAD~1..HEAD");
  assert.equal(run.code, 0, run.err);
  for (const name of ["commits", "pr-size", "files", "writing", "autonomy", "connectors", "projects", "delivery", "decisions", "health", "conventions"])
    assert.match(run.out, new RegExp(`✓ ${name}: no violations`));
  mkdirSync(join(dir, "lib"));
  for (const f of ["a", "b"]) execFileSync("git", ["-C", dir, "mv", `src/${f}.ts`, `lib/${f}.ts`], { stdio: "ignore" });
  commit(`(refactor): move two files${TRAILER}`, {});
  const moved = factory(dir, "check", "commits", "HEAD~1..HEAD");
  assert.equal(moved.code, 0, moved.err);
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

  const yaml = readFileSync(join(dir, "factory/projects/factory/project.yaml"), "utf8").replace("  - AGENTS.md", "  - rules/gone.md");
  commit(`(fix): a context file that is gone${TRAILER}`, { "factory/projects/factory/project.yaml": yaml, "README.md": "# context\n" });
  const context = factory(dir, "check", "projects");
  assert.equal(context.code, 1);
  assert.match(context.err, /\[project-context-file\] rules\/gone.md does not exist/);

  const decision = (n: string, extra = "") =>
    `---\nid: ADR-${n}\ntitle: "T"\nstatus: accepted\ndate: 2026-12-10\ndecision-makers: ["@ada"]\n${extra}---\n# ${n}\n`;
  commit(`(add): two decisions${TRAILER}`, {
    "factory/decisions/0001-a.md": decision("0001"),
    "factory/decisions/0002-b.md": decision("0002", "supersedes: [ADR-0001]\n"),
  });
  commit(`(add): a wide exception${TRAILER}`, {
    "factory/health/exceptions.yaml": "exceptions:\n  - { tool: knip, file: src/*, name: x }\n",
    "README.md": "# y\n",
  });
  const health = factory(dir, "check", "health");
  assert.equal(health.code, 1);
  assert.match(health.err, /exceptions.yaml #1 \[health-wildcard\] file names one finding/);
  const rule =
    "rules:\n  - { id: no-todo, files: '^src/', detect: { regex: { pattern: 'TODO' } }, message: Open an issue instead., context: [rules.md#todo] }\n";
  commit(`(add): a convention${TRAILER}`, {
    "factory/conventions.yaml": rule,
    "rules.md": "# Rules\n\n## Todo\n\nTrack work in issues, not comments.\n",
    "src/c.ts": "export const c = 1; // TODO\n",
  });
  const conventions = factory(dir, "check", "conventions", "HEAD~1..HEAD");
  assert.equal(conventions.code, 1);
  assert.match(conventions.err, /src\/c\.ts:1 \[no-todo\] Open an issue instead\. See rules\.md#todo: Track work in issues, not comments\./);
  writeFileSync(join(dir, "factory/conventions.yaml"), rule.replace("context: [rules.md#todo]", "examples: [{ file: src/x.ts, good: '// TODO' }]"));
  const examples = factory(dir, "conventions", "--test");
  assert.equal(examples.code, 1);
  assert.match(examples.err, /no-todo example 1 \[conventions-example\] the good example in src\/x\.ts is flagged/);
  const links = factory(dir, "check", "decisions");
  assert.equal(links.code, 1);
  assert.match(links.err, /0002-b\.md \[decision-link\] ADR-0001 must have status superseded/);
  const manifest = factory(dir, "manifest");
  assert.equal(manifest.code, 0, manifest.err);
  assert.match(manifest.out, /10\/10 Decisions|5\/10 Decisions/);
  assert.equal(JSON.parse(readFileSync(join(dir, ".factory/manifest.json"), "utf8")).kind, "FactoryManifest");
  const index = factory(dir, "decisions");
  assert.equal(index.code, 0, index.err);
  assert.deepEqual(
    JSON.parse(readFileSync(join(dir, ".factory/decisions.json"), "utf8")).map((d: { id: string }) => d.id),
    ["ADR-0001", "ADR-0002"],
  );
});

test("factory init fills in the Copier owner and mode, and says when it has no answers", () => {
  const { dir } = repo();
  assert.equal(factory(dir, "init").code, 1);
  mkdirSync(join(dir, ".github"), { recursive: true });
  writeFileSync(join(dir, ".github/CODEOWNERS"), readFileSync(join(ROOT, ".github/CODEOWNERS"), "utf8").replace(/\r?\n/g, "\r\n"));
  writeFileSync(join(dir, ".copier-answers.yml"), "owner: '@acme/platform'\nstarting_mode: auto\n");
  writeFileSync(join(dir, "factory/wizard.yaml"), readFileSync(join(ROOT, "factory/wizard.yaml"), "utf8"));
  writeFileSync(join(dir, "package.json"), '{ "scripts": { "test": "node --test", "lint": "eslint .", "factory": "factory" } }\n');
  mkdirSync(join(dir, "integrations/crm"), { recursive: true });
  writeFileSync(join(dir, "integrations/crm/connector.yaml"), '# CRM.\nname: crm\nowner: "@lauPhilip"\n');
  writeFileSync(join(dir, ".gitignore"), "bin/");
  const run = factory(dir, "init");
  assert.equal(run.code, 0, run.err);
  assert.match(
    run.out,
    /✓ init: updated .github\/CODEOWNERS, factory\/autonomy.yaml, factory\/wizard.yaml, integrations\/crm\/connector.yaml, .gitignore, factory\/health\/tools.yaml/,
  );
  assert.equal(readFileSync(join(dir, "integrations/crm/connector.yaml"), "utf8"), '# CRM.\nname: crm\nowner: "@acme/platform"\n');
  assert.equal(readFileSync(join(dir, ".gitignore"), "utf8"), "bin/\n.factory/\n", "the local event log and worktrees stay out of git");
  assert.deepEqual(
    parseYaml(readFileSync(join(dir, "factory/health/tools.yaml"), "utf8")).tools.map((t: { name: string }) => t.name),
    ["knip"],
  );
  const checks = parseYaml(readFileSync(join(dir, "factory/wizard.yaml"), "utf8")).checks;
  assert.deepEqual(
    checks.map((c: { name: string }) => c.name),
    ["lint", "tests", "deadcode", "secrets", "packages", "factory"],
    "no format check without Prettier",
  );
  const owners = readFileSync(join(dir, ".github/CODEOWNERS"), "utf8");
  assert.match(owners, /^\*\s+@acme\/platform\r$/m);
  assert.ok(!/[^\r]\n/.test(owners), "keeps Windows line endings");
  const map = readFileSync(join(dir, "factory/autonomy.yaml"), "utf8");
  assert.match(map, /^default_mode: auto$/m);
  assert.doesNotMatch(map, /default_level/);
  const zones = parseYaml(map).zones as { name: string; paths: string[]; mode: string }[];
  assert.ok(!zones.some((z) => z.name === "tooling" || z.name === "wizard"), "our own zones are gone");
  assert.deepEqual(
    zones.find((z) => z.name === "factory"),
    undefined,
  );
  assert.ok(!readFileSync(join(dir, "factory/wizard.yaml"), "utf8").includes("@lauPhilip"), "agent cards get the owner");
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
  writeFileSync(join(dir, "factory/files.yaml"), 'languages:\n  c: [".ts"]\n');
  assert.equal(factory(dir, "check", "files", "HEAD~1..HEAD").code, 0);
  writeFileSync(join(dir, "factory/files.yaml"), 'languages:\n  lisp: [".el"]\n');
  assert.match(factory(dir, "check", "files", "HEAD~1..HEAD").err, /\[files-config\] unknown comment style "lisp"/);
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
  const files = Object.fromEntries(
    Array.from({ length: 20 }, (_, i) => [`rules/r${i}.md`, '---\nowner: "@acme"\nstatus: active\nreview_by: 2099-01-01\n---\n# rule\n']),
  );
  commit(`(add): factory setup${TRAILER}`, { ...files, ".copier-answers.yml": "owner: '@acme'\n" });
  const run = factory(dir, "check", "all", "HEAD~1..HEAD");
  assert.equal(run.code, 0, run.err);
  commit(`(add): too many${TRAILER}`, { "a.md": "a\n", "b.md": "b\n", "c.md": "c\n", "d.md": "d\n" });
  assert.match(factory(dir, "check", "commits", "HEAD~1..HEAD").err, /\[files-per-commit\]/);
});

test("factory shows usage and exits 2 for an unknown command or a missing origin/main", () => {
  const { dir } = repo();
  const run = factory(dir, "check", "nope");
  assert.equal(run.code, 2);
  assert.match(run.err, /Usage: factory check </);
  assert.match(run.err, /factory secrets\|packages \[range\]/);
  const noMain = factory(dir, "check", "all");
  assert.equal(noMain.code, 2);
  assert.match(noMain.err, /✗ commits: origin\/main\.\.HEAD not found\. Run "git fetch origin main"/);
  assert.doesNotMatch(noMain.err, /at .*\(|node:internal/);
});

test("factory readiness lists blockers, runs checks with --run, and exits 1 until the repo is ready", () => {
  const { dir, commit } = repo();
  commit(`(add): checks${TRAILER}`, {
    "factory/wizard.yaml": 'checks:\n  - name: tests\n    run: node -e "process.exit(1)"\n    tests: test/*.js\n',
    ".env": "KEY=1\n",
  });
  const first = factory(dir, "readiness", "--run");
  assert.equal(first.code, 1);
  assert.match(first.out, /✗ check tests: fails before any agent change/);
  assert.match(first.out, /✗ secrets: secret files in git: \.env/);
  assert.match(first.out, /2 thing\(s\) block agents\./);

  execFileSync("git", ["-C", dir, "rm", "-q", "--cached", ".env"]);
  commit(`(fix): passing tests${TRAILER}`, {
    "factory/wizard.yaml": 'checks:\n  - name: tests\n    run: node -e "process.exit(0)"\n    tests: test/*.js\n',
    ".gitignore": ".factory/\n.env\n",
  });
  const json = JSON.parse(factory(dir, "readiness", "--run", "--json").out) as { name: string; level: string }[];
  assert.equal(json.find((i) => i.name === "check tests")?.level, "ok");
  assert.equal(json.find((i) => i.name === "secrets")?.level, "ok");
  assert.equal(json.filter((i) => i.level === "block").length, 0);
});

test("factory check writing scores plain English and flags new long sentences, but not code, tables or old lines", () => {
  assert.deepEqual(["cat", "table", "readable", "the"].map(syllables), [1, 2, 3, 1]);
  assert.deepEqual(prose("# Title\n\n<!-- a\nlong note -->Run it. Then stop.\n\n```\nlong code line here\n```\n| a | b |\n- [Docs](https://x.org) help."), [
    "Run it.",
    "Then stop.",
    "Docs help.",
  ]);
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
  commit(`(add): copier setup${TRAILER}`, { ".copier-answers.yml": "owner: '@a'\n", "docs/d.md": `# D\n\n${long}\n` });
  assert.equal(factory(dir, "check", "writing", "HEAD~1..HEAD").code, 0, "a Copier setup is the template's text");
});
