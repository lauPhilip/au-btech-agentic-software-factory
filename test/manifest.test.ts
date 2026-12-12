// Tests for the factory manifest in src/manifest.ts: it matches its schema, reads the repo's own config, and scores each SFF area from what it finds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { buildManifest, scoreFactory, STATIONS } from "../src/manifest.ts";

const schema = JSON.parse(readFileSync(new URL("../factory/manifest.schema.json", import.meta.url), "utf8"));

function tree(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "factory-manifest-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

const score = (root: string, rfc: string) => scoreFactory(root).find((s) => s.rfc === rfc)?.score;

test("the manifest of this repository matches its schema and names its parts", () => {
  const manifest = buildManifest(".", new Date("2026-12-11T10:00:00Z")) as Record<string, unknown>;
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  assert.ok(validate(manifest), JSON.stringify(validate.errors));
  assert.deepEqual(manifest.stations, STATIONS);
  const zones = manifest.zones as { name: string; mode: string }[];
  assert.deepEqual(["governance", "docs", "secrets"].map((n) => zones.find((z) => z.name === n)?.mode), ["manual", "auto", "closed"]);
  assert.ok((manifest.agents as { name: string; local: boolean }[]).some((a) => a.name === "local" && a.local));
  assert.ok((manifest.connectors as { name: string; tools: Record<string, number> }[]).some((c) => c.name === "economic" && c.tools.read > 0));
  assert.equal((manifest.conformance as unknown[]).length, 10);
});

test("an empty repo scores 0 where nothing is found and still makes a valid manifest", () => {
  const root = tree({ "README.md": "# x\n" });
  assert.equal(score(root, "SFF-RFC-0003"), 0);
  assert.equal(score(root, "SFF-RFC-0005"), 0);
  assert.equal(score(root, "SFF-RFC-0007"), 0);
  const manifest = buildManifest(root) as Record<string, unknown>;
  assert.equal(manifest.commit, null);
  assert.ok(new Ajv2020().compile(schema)(manifest));
});

test("each area scores from what the repo has", () => {
  const root = tree({
    ".github/ISSUE_TEMPLATE/task.yml": "body:\n  - type: textarea\n    id: done-when\n",
    "factory/decisions/0001-a.md": "# no front matter\n",
    "factory/wizard.yaml": "agents:\n  claude: { command: npx }\nchecks:\n  - name: a11y\n    run: npx axe\n",
    "brand/tokens/tokens.json": '{ "color": { "ink": { "$value": "#000", "$type": "color" } } }',
    "skills/verify/SKILL.md": "End with findings and a verdict.\n",
  });
  assert.equal(score(root, "SFF-RFC-0003"), 10);
  assert.equal(score(root, "SFF-RFC-0004"), 10);
  assert.equal(score(root, "SFF-RFC-0005"), 5);
  assert.equal(score(root, "SFF-RFC-0007"), 10);
  assert.equal(score(root, "SFF-RFC-0008"), 10);
});
