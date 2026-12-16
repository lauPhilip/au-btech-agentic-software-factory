// Unit tests for the readiness check in src/readiness.ts, with a fake probe, and for the Wizard state that keeps its result.
// A new file because no existing test covers src/readiness.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatReadiness, readiness, type Probe } from "../src/readiness.ts";
import { initial, reduce } from "../wizard/ui/state.ts";

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "readiness-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

function probe(over: Partial<Probe> = {}): Probe {
  return { has: () => true, run: () => ({ ok: true, output: "" }), tracked: () => [], ghSignedIn: () => true, ...over };
}

const WIZARD = "checks:\n  - name: tests\n    run: dotnet test\n    tests: tests/*.cs\n  - name: factory\n";
const ZONES = 'version: 1\ndefault_mode: manual\nzones:\n  - name: app\n    paths: ["src/**"]\n    mode: auto\n    owner: "@ada"\n    gates: [ci]\n';
const level = (items: ReturnType<typeof readiness>, name: string) => items.find((i) => i.name === name)?.level;

test("a repo with tests, tools, open zones and no secrets is ready, and no dead-code tool only warns", () => {
  const items = readiness(
    repo({ "factory/wizard.yaml": WIZARD, "factory/autonomy.yaml": ZONES, "factory/health/tools.yaml": "tools:\n  - { name: knip, run: npx knip }\n" }),
    probe(),
  );
  assert.deepEqual(
    items.filter((i) => i.level !== "ok"),
    [],
  );
  const bare = readiness(repo({ "factory/wizard.yaml": WIZARD, "factory/autonomy.yaml": ZONES }), probe());
  assert.equal(level(bare, "dead code"), "warn");
  assert.match(formatReadiness(bare), /Ready for agents\.$/);
  assert.match(formatReadiness(items), /Ready for agents\.$/);
});

test("no tests check, a missing program, closed zones and tracked secrets block agents", () => {
  const dir = repo({
    "factory/wizard.yaml": "checks:\n  - name: lint\n    run: ruff check\n",
    "factory/autonomy.yaml": ZONES.replace("mode: auto", "closed: true"),
  });
  const items = readiness(dir, probe({ has: (p) => p !== "ruff", tracked: () => ["src/a.py", "config/.env", "keys/id_rsa"] }));
  for (const name of ["tests", "check lint", "zones", "secrets"]) assert.equal(level(items, name), "block", name);
  assert.match(items.find((i) => i.name === "secrets")!.detail, /config\/\.env, keys\/id_rsa/);
  assert.match(formatReadiness(items), /4 thing\(s\) block agents\./);
});

test("run executes each check once and blocks one that already fails", () => {
  const ran: string[] = [];
  const secrets = "  - name: secrets\n    run: factory secrets {base}..HEAD\n";
  const dir = repo({ "factory/wizard.yaml": WIZARD + secrets, "factory/autonomy.yaml": ZONES });
  const items = readiness(dir, probe({ run: (c) => (ran.push(c), { ok: false, output: "error CS0246: type not found\n" }) }), true);
  assert.deepEqual(ran, ["dotnet test", "factory secrets HEAD..HEAD"], "{base} is HEAD before any change");
  assert.equal(level(items, "check tests"), "block");
  assert.match(items.find((i) => i.name === "check tests")!.fix!, /CS0246/);
  assert.equal(readiness(dir, probe({ run: () => ({ ok: true, output: "" }) }), true).find((i) => i.name === "check tests")?.level, "ok");
});

test("a missing config only warns, a missing agent or gh sign-in is named", () => {
  const items = readiness(repo({ "factory/autonomy.yaml": ZONES }), probe({ has: (p) => p !== "npx", ghSignedIn: () => false }));
  assert.equal(level(items, "config"), "warn");
  assert.equal(level(items, "tests"), "block");
  assert.equal(level(items, "agent"), "block");
  assert.equal(level(items, "github"), "warn");
});

test("a check that runs a missing npm script blocks without running, and a failed run's fix skips npm's log line", () => {
  const ran: string[] = [];
  const wizard = "checks:\n  - name: lint\n    run: npm run lint\n  - name: tests\n    run: npm test\n";
  const dir = repo({ "factory/wizard.yaml": wizard, "factory/autonomy.yaml": ZONES, "package.json": '{ "scripts": { "test": "x" } }' });
  const items = readiness(
    dir,
    probe({ run: (c) => (ran.push(c), { ok: false, output: "1 failing\nnpm error A complete log of this run can be found in: /x.log\n" }) }),
    true,
  );
  assert.deepEqual(ran, ["npm test"]);
  assert.match(items.find((i) => i.name === "check lint")!.fix!, /remove this check from factory\/wizard\.yaml, or add a "lint" script/);
  assert.equal(items.find((i) => i.name === "check tests")!.fix, "fix it first: 1 failing");
});

test("the Wizard keeps the latest readiness list in its state, and says while it tries each check", () => {
  const items = [{ name: "tests", level: "block" as const, detail: "no tests check" }];
  const running = reduce(initial, { type: "readiness.running", data: true });
  assert.equal(running.readinessRunning, true);
  const done = reduce(running, { type: "readiness", data: items });
  assert.deepEqual([done.readiness, done.readinessRunning], [items, false]);
});
