// Tests for how the Wizard reads factory check output and the factory's proposals, and records a decision on a proposal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdirSync, mkdtempSync, readFileSync as readText, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mainRepo, ProjectStore, readProjects } from "../wizard/server/projects.ts";
import { checkProject, readProjectChecks } from "../src/checks/projects.ts";
import { type AutonomyMap } from "../wizard/server/gate.ts";
import { parseChecks } from "../wizard/server/review.ts";
import { decideProposal, readFactory, readProposals } from "../wizard/server/factory.ts";

test("desk reads factory check output into results", () => {
  const output = "✓ commits: no violations\n✗ files: 1 violation(s)\n  a.ts [file-size] 301 lines\n";
  assert.deepEqual(parseChecks(output), [
    { name: "commits", ok: true, details: [] },
    { name: "files", ok: false, details: ["a.ts [file-size] 301 lines"] },
  ]);
});

test("desk reads the factory and records proposal decisions", () => {
  const factory = readFactory(".");
  assert.ok((factory.autonomy as AutonomyMap).zones.some((z) => z.name === "wizard"));
  assert.deepEqual(
    factory.connectors.filter((c) => ["economic", "signals"].includes(c.name)).map((c) => [c.name, c.added]),
    [
      ["economic", false],
      ["signals", false],
    ],
  );

  const dir = mkdtempSync(join(tmpdir(), "desk-proposal-"));
  mkdirSync(join(dir, "specs/x"), { recursive: true });
  writeFileSync(join(dir, "specs/x/proposal.md"), "# Proposal: X\n\n- **Status:** draft\n");
  assert.deepEqual(
    readProposals(dir, ["specs/x/proposal.md", "src/a.ts"]).map((p) => p.status),
    ["draft"],
  );
  assert.equal(decideProposal(dir, "specs/x/proposal.md", "approved").status, "approved");
  assert.match(readText(join(dir, "specs/x/proposal.md"), "utf8"), /- \*\*Status:\*\* approved/);
  assert.throws(() => decideProposal(dir, "../etc/proposal.md", "approved"));

  const [project] = readProjects(".");
  assert.equal(mainRepo(project).github, "lauPhilip/au-btech-agentic-software-factory");
  assert.equal(project.threads.approval, "ask");
  assert.match(project.context, /The lead agent coordinates/);
  assert.deepEqual(readProjectChecks(), []);
  const schema = JSON.parse(readFileSync(new URL("../factory/project.schema.json", import.meta.url), "utf8"));
  const two = { ...project, context: undefined, notes: undefined, repos: [{ github: "a/b" }, { github: "a/c" }], agent: "nope", connectors: ["sap"] };
  delete two.context;
  for (const key of ["notes", "files"] as const) delete two[key];
  assert.deepEqual(
    checkProject("other", two, false, schema, "p", ["claude"], ["economic"]).map((v) => v.rule),
    ["project-name", "project-main-repo", "project-agent", "project-connector", "project-context"],
  );
  assert.deepEqual(checkProject("x", { name: "x" }, true, schema, "p").map((v) => v.rule)[0], "project-schema");
  const fixed = { ...two, name: "x", repos: [{ github: "a/b" }], connectors: [], model: "qwen3:8b" };
  assert.deepEqual(
    checkProject("x", { ...fixed, agent: "codex" }, true, schema, "p", ["claude", "codex", "local"], [], ["local"]).map((v) => v.rule),
    ["project-model"],
  );
  assert.deepEqual(checkProject("x", { ...fixed, agent: "local" }, true, schema, "p", ["claude", "codex", "local"], [], ["local"]), []);

  const store = new ProjectStore(join(dir, "settings", "wizard.json"));
  assert.throws(() => store.link("a/b", dir));
  store.link("lauPhilip/au-btech-agentic-software-factory", ".");
  assert.deepEqual(
    store.projects().map((p) => p.name),
    ["factory"],
  );
  store.unlink("lauPhilip/au-btech-agentic-software-factory");
  assert.deepEqual(store.repos(), {});
});
