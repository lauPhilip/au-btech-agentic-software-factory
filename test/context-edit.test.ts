// Tests for changing a project's context from the Context box (wizard/server/context-edit.ts) and for my notes (wizard/server/mine.ts):
// save, add and remove items, keep project.yaml comments, refuse what breaks the caps or the file rules, and Mark reviewed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addItem, markReviewed, removeItem, saveItem } from "../wizard/server/context-edit.ts";
import { contextView } from "../wizard/server/context.ts";
import { mineDir, readMine, setMineRoot } from "../wizard/server/mine.ts";

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "context-edit-"));
  mkdirSync(join(dir, "factory/projects/p"), { recursive: true });
  mkdirSync(join(dir, "rules"));
  writeFileSync(join(dir, "factory/autonomy.yaml"), "zones:\n  - name: secrets\n    paths: ['**/secrets/**']\n    closed: true\n");
  writeFileSync(
    join(dir, "factory/projects/p/project.yaml"),
    "# Keep me\nversion: 1\nname: p\ndescription: P\nrepos: [{ github: a/b }]\nthreads: { approval: ask, workspace: local }\n",
  );
  writeFileSync(join(dir, "factory/projects/p/context.md"), "Brief\n");
  writeFileSync(join(dir, "rules/code.md"), "Small PRs\n");
  return dir;
}

test("notes: add, save and remove; the brief can be saved but not removed; caps are kept", () => {
  const dir = repo();
  setMineRoot(undefined);
  assert.equal(addItem(dir, "p", "note", "Release plan"), "factory/projects/p/notes/release-plan.md");
  assert.throws(() => addItem(dir, "p", "note", "release plan"), /already exists/);
  assert.throws(() => addItem(dir, "p", "note", " !! "), /give the note a name/);
  saveItem(dir, "p", "factory/projects/p/notes/release-plan.md", "Ship on Friday");
  assert.equal(readFileSync(join(dir, "factory/projects/p/notes/release-plan.md"), "utf8"), "Ship on Friday\n");
  saveItem(dir, "p", "context.md", "New brief");
  assert.equal(contextView(dir, "p").items[0].text, "New brief\n");
  assert.throws(() => saveItem(dir, "p", "context.md", "x".repeat(9000)), /keep each file under 8 KB/);
  assert.throws(() => removeItem(dir, "p", "context.md"), /the brief stays/);
  assert.throws(() => saveItem(dir, "p", "nope.md", "x"), /no context item "nope.md"/);
  removeItem(dir, "p", "factory/projects/p/notes/release-plan.md");
  assert.ok(!existsSync(join(dir, "factory/projects/p/notes/release-plan.md")));
  for (const n of ["a", "b"]) {
    addItem(dir, "p", "note", n);
    saveItem(dir, "p", `factory/projects/p/notes/${n}.md`, "x".repeat(8190));
  }
  addItem(dir, "p", "note", "c");
  assert.throws(() => saveItem(dir, "p", "factory/projects/p/notes/c.md", "x".repeat(8190)), /keep it under 24 KB in all/);
});

test("context files: add and remove keep project.yaml comments; missing, closed and repo-file edits are refused", () => {
  const dir = repo();
  assert.equal(addItem(dir, "p", "file", "rules\\code.md"), "rules/code.md");
  assert.match(readFileSync(join(dir, "factory/projects/p/project.yaml"), "utf8"), /^# Keep me[\s\S]*context_files:\n  - rules\/code.md/);
  assert.throws(() => addItem(dir, "p", "file", "rules/code.md"), /already a context file/);
  assert.throws(() => addItem(dir, "p", "file", "rules/gone.md"), /rules\/gone.md does not exist/);
  assert.throws(() => addItem(dir, "p", "file", "a/secrets/k.md"), /in a closed zone/);
  assert.throws(() => saveItem(dir, "p", "rules/code.md", "x"), /edit it in your editor/);
  removeItem(dir, "p", "rules/code.md");
  assert.doesNotMatch(readFileSync(join(dir, "factory/projects/p/project.yaml"), "utf8"), /context_files/);
  assert.equal(readFileSync(join(dir, "rules/code.md"), "utf8"), "Small PRs\n");
});

test("my notes stay in the Wizard's folder, apart per repo, and count in the view", () => {
  const dir = repo();
  const data = mkdtempSync(join(tmpdir(), "wizard-data-"));
  setMineRoot(undefined);
  assert.throws(() => addItem(dir, "p", "mine", "Away"), /need the Wizard's data folder/);
  setMineRoot(data);
  assert.equal(addItem(dir, "p", "mine", "Away"), "away.md");
  saveItem(dir, "p", "away.md", "Away 20 to 27 Dec");
  assert.ok(mineDir(dir, "p")?.startsWith(join(data, "context")));
  assert.ok(!existsSync(join(dir, "factory/projects/p/notes")));
  assert.deepEqual(readMine(dir, "p"), [{ path: "away.md", text: "Away 20 to 27 Dec\n" }]);
  assert.deepEqual(readMine(repo(), "p"), []);
  assert.deepEqual(
    contextView(dir, "p").items.map((i) => `${i.kind} ${i.name}`),
    ["brief context.md", "mine away.md"],
  );
  removeItem(dir, "p", "away.md");
  assert.deepEqual(readMine(dir, "p"), []);
  setMineRoot(undefined);
});

test("Mark reviewed sets review_by 90 days out and keeps comments", () => {
  const dir = repo();
  assert.equal(markReviewed(dir, "p", new Date("2026-12-15T12:00:00Z")), "2027-03-15");
  assert.match(readFileSync(join(dir, "factory/projects/p/project.yaml"), "utf8"), /^# Keep me[\s\S]*review_by: 2027-03-15/);
});
