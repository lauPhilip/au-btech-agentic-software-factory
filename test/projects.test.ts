// Unit tests for a project's repos: the schema takes a one-line about per repo, and each repo gets a state from where it is checked out on
// this machine (linked, not linked, or read only when it has no factory/ folder). A new file because test/checks.test.ts is at the size limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkProject } from "../src/checks/projects.ts";
import { repoStates } from "../wizard/server/projects.ts";

const schema = JSON.parse(readFileSync(new URL("../factory/project.schema.json", import.meta.url), "utf8"));
const project = (repos: unknown[]) => ({ version: 1, name: "shop", description: "d", repos, threads: { approval: "ask", workspace: "local" } });

test("a repo may carry a short about line for the lead", () => {
  assert.deepEqual(checkProject("shop", project([{ github: "acme/web", main: true, about: "Storefront, TypeScript." }]), true, schema, "p"), []);
  const rules = checkProject("shop", project([{ github: "acme/web", about: "" }]), true, schema, "p").map((v) => v.rule);
  assert.deepEqual(rules, ["project-schema"]);
});

test("the main repo is the one the Wizard opened, others are linked, not linked, or read only", () => {
  const home = mkdtempSync(join(tmpdir(), "home-"));
  const web = mkdtempSync(join(tmpdir(), "web-"));
  const legacy = mkdtempSync(join(tmpdir(), "legacy-"));
  mkdirSync(join(home, "factory"));
  mkdirSync(join(web, "factory"));
  const repos = [{ github: "acme/home", main: true }, { github: "acme/web", about: "Storefront." }, { github: "acme/legacy" }, { github: "acme/api" }, { github: "acme/gone" }];
  const paths = { "acme/web": web, "acme/legacy": legacy, "acme/gone": join(tmpdir(), "no-such-checkout-here") };
  const states = repoStates({ repos }, home, paths);
  assert.deepEqual(states.map((r) => [r.github, r.state]), [
    ["acme/home", "linked"],
    ["acme/web", "linked"],
    ["acme/legacy", "read only"],
    ["acme/api", "not linked"],
    ["acme/gone", "not linked"],
  ]);
  assert.deepEqual([states[0].path, states[1].path, states[1].about, states[3].path], [home, web, "Storefront.", undefined]);
  assert.equal(repoStates({ repos: [{ github: "acme/one" }] }, home, {})[0].state, "linked", "a single repo is the main one");
});
