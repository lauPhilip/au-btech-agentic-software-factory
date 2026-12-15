// Feature test for the Verify station in the Wizard: after all checks pass at the latest commit, the person presses Verify, a verifier thread
// starts on its own worktree, and its verdict and findings show in Diff and checks with the commit. An edit after that makes the verdict out of date.
// Approving a proposal then logs an acceptance record with the commit, the checks and the verdict. A committed UI change gets real
// screenshots from a hidden Electron window, before and after, saved as evidence, logged and shown in Diff and checks. The task
// names refunds, so the verifier gets the domain examples from domain/refunds as criteria and reports each one. A thread that adds a function gets a
// duplicate hunt in the Verify prompt; the duplicate it reports shows as a finding and holds Open draft PR.
// A changed test runs on the base commit too, to show it goes red then green, and a stand-in mutation tool scores the changed source file.
// A new file because test/feature/checks.feature.test.ts runs with checks that fail, and Verify needs them to pass.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openWizard, pickProject, wizardYaml, type Wizard } from "./wizard.ts";

const DOMAIN = {
  "domain/refunds/rules.md": '---\nowner: "@expert"\ntopic: Refunds\n---\n\n# Refunds\n',
  "domain/refunds/examples.md":
    "| Case | Input | Expected | Kind |\n| --- | --- | --- | --- |\n| other account | Refund to another account | Refused | never |\n",
};
const PORT = 20000 + Math.floor(Math.random() * 20000);
const NOOP = JSON.stringify(`"${process.execPath}" -e ""`);
const RELATED = JSON.stringify(`"${process.execPath}" --test {files}`);
const CHECKS = `max_threads: 12\nchecks:\n  - { name: lint, run: ${NOOP} }\n  - { name: tests, run: ${NOOP}, related: ${RELATED}, tests: "test/*.test.mjs" }\nmutation: { run: ${JSON.stringify(`"${process.execPath}" mut.mjs {files}`)}, report: report.json }\n`;
const MUT = `import { writeFileSync } from "node:fs";\nconst files = process.argv.slice(2);\nwriteFileSync("report.json", JSON.stringify({ files: Object.fromEntries(files.map((f) => [f, { mutants: [{ status: "Killed" }, { status: "Survived" }] }])) }));\n`;
const TOTAL = (n: number) =>
  `import { test } from "node:test";\nimport assert from "node:assert";\nimport { total } from "../src/total.mjs";\ntest("total", () => assert.equal(total, ${n}));\n`;
const SHOTS = `screenshots:\n  start: ${JSON.stringify(`"${process.execPath}" serve.mjs ${PORT}`)}\n  url: http://127.0.0.1:${PORT}\n  widths: [800, 375]\n`;
const SERVE = `import { createServer } from "node:http"; import { readFileSync } from "node:fs";
createServer((_q, s) => s.end(readFileSync("web/index.html"))).listen(${PORT});\n`;
let wizard: Wizard;

before(async () => {
  wizard = await openWizard({
    approval: "auto",
    files: {
      "factory/wizard.yaml": wizardYaml() + CHECKS + SHOTS,
      "serve.mjs": SERVE,
      "web/index.html": "<h1>Before</h1>",
      "src/total.mjs": "export const total = 1;\n",
      "mut.mjs": MUT,
      ...DOMAIN,
    },
  });
  await pickProject(wizard.page);
});

after(async () => {
  await wizard?.close();
});

const pane = () => wizard.page.getByRole("region", { name: "Thread" });
const checks = () => pane().getByRole("list", { name: "Checks" });
const events = (type: string) =>
  readdirSync(join(wizard.repo, ".factory/wizard"))
    .filter((f) => f.endsWith(".jsonl"))
    .flatMap((f) =>
      readFileSync(join(wizard.repo, ".factory/wizard", f), "utf8")
        .split("\n")
        .filter((l) => l.includes(`"type":"${type}"`)),
    )
    .map((l) => JSON.parse(l).data);
const author = () => readdirSync(join(wizard.repo, ".factory/worktrees")).find((d) => !d.startsWith("verify-"))!;

test("Verify starts a verifier thread and shows its verdict and findings with the commit", async () => {
  const { page } = wizard;
  await page.getByRole("button", { name: "Start lead for demo" }).click();
  await page.getByRole("textbox", { name: "Message the lead" }).fill("start thread: verify the refunds work");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("Thread: started.").waitFor();
  await page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /^verify the refunds work/ })
    .click();
  await pane().getByText("Done: verify the refunds work", { exact: true }).waitFor();
  await pane().getByRole("tab", { name: "Diff and checks" }).click();
  await pane().getByRole("button", { name: "Run all checks" }).click();
  await checks()
    .getByText(/^At commit [0-9a-f]{7}$/)
    .waitFor();
  await pane().getByRole("button", { name: "Verify", exact: true }).click();
  await checks()
    .getByText(/^Verdict: verified at [0-9a-f]{7}$/)
    .waitFor();
  await checks().getByText("minor docs: The title could be clearer.", { exact: false }).waitFor();
  await checks().getByText("Fix: name the demo").waitFor();
  const sarif = readdirSync(join(wizard.repo, ".factory/results")).find((f) => f.endsWith("-verify.sarif.json"))!;
  assert.equal(JSON.parse(readFileSync(join(wizard.repo, ".factory/results", sarif), "utf8")).runs[0].results[0].ruleId, "docs");
  await page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /Verify [0-9a-f]{7}: verify the refunds work/ })
    .waitFor();
  assert.equal(readdirSync(join(wizard.repo, ".factory/worktrees")).filter((d) => d.startsWith("verify-")).length, 1);
  await page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /Verify [0-9a-f]{7}: verify the refunds work/ })
    .click();
  await pane().getByRole("tab", { name: "Agent" }).click();
  await pane().getByText("Example: refunds/other account: met in the fake run", { exact: false }).waitFor();
  await pane().getByText("C1: Example refunds/other account (never): Refund to another account -> Refused [example]", { exact: false }).waitFor();
  await page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /^verify the refunds work/ })
    .click();
  await pane().getByRole("tab", { name: "Diff and checks" }).click();
});

test("an edit after the verdict makes it out of date", async () => {
  writeFileSync(join(wizard.repo, ".factory/worktrees", author(), "README.md"), "# Changed\n");
  await pane().getByRole("button", { name: "Refresh", exact: true }).click();
  await checks()
    .getByText(/^Verdict: verified at [0-9a-f]{7}, out of date$/)
    .waitFor();
});

test("approving a proposal records who accepted which commit, with the checks and verdict behind it", async () => {
  mkdirSync(join(wizard.repo, ".factory/worktrees", author(), "specs/demo"), { recursive: true });
  writeFileSync(join(wizard.repo, ".factory/worktrees", author(), "specs/demo/proposal.md"), "# Proposal: demo\n\n- **Status:** draft\n");
  await pane().getByRole("tab", { name: "Proposal" }).click();
  await pane().getByText("specs/demo/proposal.md").waitFor();
  await pane().getByRole("button", { name: "Approve", exact: true }).click();
  const log = join(wizard.repo, ".factory/wizard");
  const accepted = () =>
    readdirSync(log).flatMap((f) =>
      readFileSync(join(log, f), "utf8")
        .split("\n")
        .filter((l) => l.includes('"type":"acceptance"')),
    );
  for (let i = 0; i < 40 && accepted().length === 0; i++) await new Promise((r) => setTimeout(r, 250));
  const event = JSON.parse(accepted()[0]);
  assert.equal(event.actor, "human");
  assert.deepEqual([event.data.what, event.data.decision, event.data.verdict.verdict, event.data.verdict.current], ["proposal", "approved", "verified", false]);
  assert.equal(event.data.checks.commit, event.data.commit);
});

test("Verify runs the changed tests on the base commit: a real test goes red then green, a weak one stays green", async () => {
  const tree = join(wizard.repo, ".factory/worktrees", author());
  mkdirSync(join(tree, "test"), { recursive: true });
  writeFileSync(join(tree, "src/total.mjs"), "export const total = 2;\n");
  writeFileSync(join(tree, "test/total.test.mjs"), TOTAL(2));
  writeFileSync(join(tree, "test/weak.test.mjs"), TOTAL(2).replace("assert.equal(total, 2)", "assert.ok(true)"));
  execFileSync("git", ["-C", tree, "-c", "user.name=t", "-c", "user.email=t@t", "add", "-A"]);
  execFileSync("git", ["-C", tree, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "total is 2"]);
  await pane().getByRole("tab", { name: "Diff and checks" }).click();
  await pane().getByRole("button", { name: "Run all checks" }).click();
  await checks()
    .getByText(/^At commit [0-9a-f]{7}$/)
    .waitFor();
  await pane().getByRole("button", { name: "Verify", exact: true }).click();
  const log = join(wizard.repo, ".factory/wizard");
  const runs = () =>
    readdirSync(log)
      .filter((f) => f.endsWith(".jsonl"))
      .flatMap((f) =>
        readFileSync(join(log, f), "utf8")
          .split("\n")
          .filter((l) => l.includes('"type":"redgreen"')),
      )
      .map((l) => JSON.parse(l).data)
      .filter((d) => d.tests.length > 0);
  for (let i = 0; i < 240 && runs().length === 0; i++) await new Promise((r) => setTimeout(r, 250));
  const kinds = Object.fromEntries(runs()[0].tests.map((t: { file: string; kind: string }) => [t.file, t.kind]));
  assert.deepEqual(kinds, { "test/total.test.mjs": "red-green", "test/weak.test.mjs": "always-green" });
  assert.ok(readdirSync(join(wizard.repo, ".factory/results")).some((f) => f.endsWith("-redgreen.json")));
  const proofs = () => events("proof.checked").filter((d) => d.commit === runs()[0].commit);
  for (let i = 0; i < 240 && proofs().length === 0; i++) await new Promise((r) => setTimeout(r, 250));
  const record = proofs()[0];
  assert.deepEqual(
    [record.status, record.criteria[0].id, record.criteria[0].evidence[0].note, record.redgreen],
    ["proven", "C1", "seen, not replayed", { "red-green": 1, "always-green": 1 }],
  );
  assert.ok(readdirSync(join(wizard.repo, ".factory/results")).includes(`${record.commit}-proof.json`));
  assert.deepEqual(record.mutation, { files: [{ file: "src/total.mjs", score: 50, survived: 1 }], low: ["src/total.mjs"] });
  await checks()
    .getByText(`Proof: proven at ${record.commit.slice(0, 7)}`, { exact: true })
    .waitFor();
  await checks().getByText("C1 proven: Example refunds/other account", { exact: false }).waitFor();
  await checks().getByText("run npm test: seen, not replayed", { exact: true }).waitFor();
});

test("a committed UI change gets before and after screenshots as Verify evidence", async () => {
  const tree = join(wizard.repo, ".factory/worktrees", author());
  writeFileSync(join(tree, "web/index.html"), "<h1>After</h1><script>console.error('broken button')</script>");
  execFileSync("git", ["-C", tree, "-c", "user.name=t", "-c", "user.email=t@t", "add", "-A"]);
  execFileSync("git", ["-C", tree, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "ui change"]);
  await pane().getByRole("tab", { name: "Diff and checks" }).click();
  await pane().getByRole("button", { name: "Run all checks" }).click();
  const head = execFileSync("git", ["-C", tree, "rev-parse", "--short=7", "HEAD"], { encoding: "utf8" }).trim();
  await checks().getByText(`At commit ${head}`, { exact: true }).waitFor();
  await pane().getByRole("button", { name: "Verify", exact: true }).click();
  const log = join(wizard.repo, ".factory/wizard");
  const shots = () =>
    readdirSync(log)
      .filter((f) => f.endsWith(".jsonl"))
      .flatMap((f) =>
        readFileSync(join(log, f), "utf8")
          .split("\n")
          .filter((l) => l.includes('"type":"verify.screenshots"')),
      );
  for (let i = 0; i < 480 && shots().length === 0; i++) await new Promise((r) => setTimeout(r, 250));
  const event = JSON.parse(shots()[0]);
  assert.deepEqual(event.data.errors, []);
  assert.deepEqual(
    event.data.shots.map((s: { side: string; width: number }) => `${s.side} ${s.width}`),
    ["before 800", "before 375", "after 800", "after 375"],
  );
  for (const s of event.data.shots) assert.equal(readFileSync(s.path).subarray(1, 4).toString(), "PNG");
  assert.deepEqual(event.data.shots[0].console, []);
  assert.match(event.data.shots[2].console.join("\n"), /error: broken button/);
  await checks()
    .getByText(/^Screenshots at [0-9a-f]{7} \(4\)$/)
    .click();
  await checks().getByRole("img", { name: "after / at 375px" }).waitFor();
  assert.equal(await checks().getByRole("img").count(), 4);
  assert.equal(await checks().getByText("error: broken button").count(), 2);
});

test("Verify hunts duplicates of the new functions, shows each one as a finding, and a reuse holds the draft PR", async () => {
  const { page } = wizard;
  await page.getByRole("textbox", { name: "Message the lead" }).fill("start thread: add a helper");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /^add a helper/ })
    .click();
  await page.locator("wizard-lead").getByText('Thread "add a helper" is now idle.').waitFor();
  await pane().getByRole("tab", { name: "Diff and checks" }).click();
  await pane().getByText("export function toCents(x: number): number {").waitFor();
  await pane().getByRole("button", { name: "Run all checks" }).click();
  await checks()
    .getByText(/^At commit [0-9a-f]{7}$/)
    .waitFor();
  await pane().getByRole("button", { name: "Verify", exact: true }).click();
  await checks()
    .getByText(/^Verdict: verified at [0-9a-f]{7}$/)
    .waitFor();
  await checks().getByText("major duplicate: toCents repeats src/old.ts:cents.", { exact: false }).waitFor();
  await pane().getByRole("button", { name: "Open draft PR" }).click();
  await page
    .getByRole("alert")
    .getByText(/Verify found code that already exists: src\/money\.ts:1 toCents repeats src\/old\.ts:cents\. Decision: reuse/)
    .first()
    .waitFor();
});

test("without proof the draft PR waits, and a person can open it anyway with a reason that is logged", async () => {
  const { page } = wizard;
  await page.getByRole("textbox", { name: "Message the lead" }).fill("start thread: try the gate");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /^try the gate/ })
    .click();
  await page.locator("wizard-lead").getByText('Thread "try the gate" is now idle.').waitFor();
  const tree = join(
    wizard.repo,
    ".factory/worktrees",
    readdirSync(join(wizard.repo, ".factory/worktrees")).find((d) => d.includes("try-the-gate"))!,
  );
  writeFileSync(join(tree, "NOTES.md"), "# Notes\n");
  execFileSync("git", ["-C", tree, "-c", "user.name=t", "-c", "user.email=t@t", "add", "-A"]);
  execFileSync("git", ["-C", tree, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "notes"]);
  await pane().getByRole("tab", { name: "Diff and checks" }).click();
  await pane().getByRole("button", { name: "Run all checks" }).click();
  await checks()
    .getByText(/^At commit [0-9a-f]{7}$/)
    .waitFor();
  await pane().getByRole("button", { name: "Refresh", exact: true }).click();
  await pane().getByRole("list", { name: "Changed files" }).getByText("NOTES.md", { exact: false }).waitFor();
  await pane().getByRole("button", { name: "Open draft PR" }).click();
  await page
    .getByRole("alert")
    .getByText(/^Proof: no Verify verdict for [0-9a-f]{7} yet/)
    .first()
    .waitFor();
  const anyway = pane().getByRole("button", { name: "Open anyway" });
  assert.equal(await anyway.isDisabled(), true);
  await pane().getByLabel("Reason to open without proof").fill("docs only, nothing to run");
  await anyway.click();
  for (let i = 0; i < 40 && events("proof.override").length === 0; i++) await new Promise((r) => setTimeout(r, 250));
  assert.deepEqual(
    events("proof.override").map((d) => [d.reason, d.by]),
    [["docs only, nothing to run", "human"]],
  );
});

test("a storyboard the verifier cites is played by the Wizard against the app, and counts as proof", async () => {
  const { page } = wizard;
  await page.getByRole("textbox", { name: "Message the lead" }).fill("start thread: show the story");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page
    .getByRole("list", { name: "Threads" })
    .getByRole("button", { name: /^show the story/ })
    .click();
  await page.locator("wizard-lead").getByText('Thread "show the story" is now idle.').waitFor();
  const tree = join(
    wizard.repo,
    ".factory/worktrees",
    readdirSync(join(wizard.repo, ".factory/worktrees")).find((d) => d.includes("show-the-story"))!,
  );
  writeFileSync(join(tree, "STORY.md"), "# Story\n");
  execFileSync("git", ["-C", tree, "-c", "user.name=t", "-c", "user.email=t@t", "add", "-A"]);
  execFileSync("git", ["-C", tree, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "story"]);
  await pane().getByRole("tab", { name: "Diff and checks" }).click();
  await pane().getByRole("button", { name: "Run all checks" }).click();
  await checks()
    .getByText(/^At commit [0-9a-f]{7}$/)
    .waitFor();
  await pane().getByRole("button", { name: "Verify", exact: true }).click();
  const head = execFileSync("git", ["-C", tree, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const proof = () => events("proof.checked").find((d) => d.commit === head);
  for (let i = 0; i < 480 && !proof(); i++) await new Promise((r) => setTimeout(r, 250));
  const story = proof().criteria[0].evidence.find((e: { kind: string }) => e.kind === "story");
  assert.deepEqual([story.status, story.note, story.ref], ["proven", "played 1 step", "proof/story.yaml"]);
  assert.match(story.sha256, /^[0-9a-f]{64}$/);
  const shots = readdirSync(join(wizard.repo, ".factory/wizard/evidence")).flatMap((d) => readdirSync(join(wizard.repo, ".factory/wizard/evidence", d)));
  assert.ok(shots.includes("story-story-1.png"));
});
