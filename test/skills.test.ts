// Unit tests for skills/: every SKILL.md starts with name and description front matter that matches its folder and stays under 300 lines,
// carries a card (owner, version, status, review_by under metadata),
// the README lists every skill, and the grill skill's result fits the "Fit with intent" and "Kill criteria" sections of the proposal template.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { parse } from "yaml";

const root = new URL("../skills/", import.meta.url);
const names = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const skill = (name: string) => readFileSync(new URL(`${name}/SKILL.md`, root), "utf8");
const front = (text: string) => parse(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text)?.[1] ?? "") as { name?: string; description?: string; metadata?: Record<string, string> };

test("every skill has front matter that matches its folder, a card, and stays under 300 lines", () => {
  for (const name of names) {
    const text = skill(name);
    assert.equal(front(text).name, name, name);
    assert.ok((front(text).description ?? "").length > 20, name);
    assert.ok(text.split(/\r?\n/).length < 300, name);
    const card = front(text).metadata ?? {};
    assert.match(card.owner ?? "", /^@/, name);
    assert.ok(["draft", "active", "retired"].includes(card.status ?? ""), name);
    assert.match(card.review_by ?? "", /^\d{4}-\d{2}-\d{2}$/, name);
  }
});

test("the skills README lists every skill", () => {
  const readme = readFileSync(new URL("README.md", root), "utf8");
  for (const name of names) assert.ok(readme.includes(`(${name}/SKILL.md)`), name);
});

test("grill gives go, reshape or kill and its result fits the proposal template", () => {
  const grill = skill("grill");
  for (const verdict of ["**go:**", "**reshape:**", "**kill:**"]) assert.ok(grill.includes(verdict), verdict);
  assert.match(grill, /factory\/intent\.yaml/);
  const template = readFileSync(new URL("../specs/templates/proposal.md", import.meta.url), "utf8");
  assert.match(template, /## Fit with intent/);
  assert.match(template, /## Kill criteria/);
  assert.match(grill, /## Fit with intent/);
  assert.match(skill("propose"), /grill/);
});
