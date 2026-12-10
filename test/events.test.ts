// Tests for the event history and export in src/events/: autonomy changes and decision records read from git, checked against factory/events.schema.json,
// and the CSV and OCEL 2.0 files the export writes. A new file because test/checks.test.ts is near the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { autonomyHistory, decisionHistory } from "../src/events/history.ts";
import { exportEvents } from "../src/events/export.ts";

test("autonomy changes and decision records come from git and export as CSV and OCEL", () => {
  const repo = mkdtempSync(join(tmpdir(), "events-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" });
  const commit = (author: string, message: string) => git("-c", `user.name=${author}`, "-c", "user.email=a@example.org", "commit", "-qam", message);
  git("init", "-q");
  mkdirSync(join(repo, "factory/decisions"), { recursive: true });
  writeFileSync(join(repo, "factory/autonomy.yaml"), "zones:\n  - { name: docs, level: 1 }\n");
  git("add", ".");
  commit("Ada Lovelace", "start");
  writeFileSync(join(repo, "factory/autonomy.yaml"), "zones:\n  - { name: docs, level: 3 }\n");
  writeFileSync(join(repo, "factory/decisions/0001-docs.md"), "# 0001\n");
  git("add", ".");
  commit("Claude", "raise docs");

  const history = autonomyHistory(repo);
  assert.deepEqual(history.map((e) => [e.zone, e.level, e.actor, e.data]), [["docs", 1, "human", { from: null, to: 1 }], ["docs", 3, "agent", { from: 1, to: 3 }]]);
  const decisions = decisionHistory(repo);
  assert.deepEqual(decisions.map((e) => [e.type, e.on_behalf_of, e.data]), [["decision.recorded", "Claude", { path: "factory/decisions/0001-docs.md" }]]);
  const valid = new Ajv2020().compile(JSON.parse(readFileSync("factory/events.schema.json", "utf8")));
  assert.ok([...history, ...decisions].every((e) => valid(e)), JSON.stringify(valid.errors));

  mkdirSync(join(repo, ".factory/wizard"), { recursive: true });
  const line = { schema: 1, at: "2030-01-01T00:00:00Z", session: "t1", type: "permission.auto", actor: "gate", zone: "docs", level: 3, data: { verdict: "allow" } };
  writeFileSync(join(repo, ".factory/wizard/t1.jsonl"), `${JSON.stringify(line)}\n${JSON.stringify({ type: "old" })}\n`);
  assert.equal(exportEvents(repo), 4);
  const csv = readFileSync(join(repo, ".factory/export/events.csv"), "utf8").trim().split("\n");
  assert.equal(csv[0], "at,session,type,actor,source,zone,level,on_behalf_of,outcome");
  assert.ok(!csv.join("\n").includes("Ada Lovelace"));
  assert.match(csv[4], /permission\.auto,gate,,docs,3,,allow$/);
  const ocel = JSON.parse(readFileSync(join(repo, ".factory/export/events.ocel.json"), "utf8"));
  assert.equal(ocel.events.length, 4);
  assert.ok(ocel.objects.some((o: { id: string }) => o.id === "zone:docs"));
});
