// Tests for proof lines and the proof checker (specs/proof): each criterion's proof is checked by the Wizard, not taken on the agent's word.
// A new file because test/verify.test.ts is at the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkProof, gateReplay, parseProof, RunLog, type ProofInputs } from "../wizard/server/proof.ts";
import type { RedGreen } from "../wizard/server/redgreen.ts";

const criteria = (n: number, bug = false) => ({
  list: Array.from({ length: n }, (_, i) => ({ id: `C${i + 1}`, text: `point ${i + 1}`, source: "issue" as const })),
  bug,
});
const redgreen: RedGreen = {
  commit: "c",
  base: "b",
  skipped: [],
  tests: [
    { file: "test/a.test.ts", base: "fail", kind: "red-green", legacy: false, output: "" },
    { file: "test/same.test.ts", base: "pass", kind: "always-green", legacy: false, output: "" },
    { file: "test/old.test.ts", base: "pass", kind: "pins", legacy: true, output: "" },
  ],
};

function folder(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "proof-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

function runs(...calls: { id: string; command: string; status: "completed" | "failed"; path?: string }[]) {
  const log = new RunLog();
  for (const c of calls) {
    log.add({
      sessionUpdate: "tool_call",
      toolCallId: c.id,
      title: c.command,
      kind: "execute",
      status: "in_progress",
      rawInput: { command: c.command },
      locations: c.path ? [{ path: c.path }] : [],
    });
    log.add({ sessionUpdate: "tool_call_update", toolCallId: c.id, status: c.status });
  }
  log.add({ sessionUpdate: "tool_call", toolCallId: "r", title: "Read a.ts", kind: "read", status: "completed" });
  return log.runs();
}

test("proof lines are read from the verifier's answer, one per criterion", () => {
  const lines = parseProof(
    'Some text\nProof: C1 test test/a.test.ts "adds"\n- **Proof:** c2 run `npm test`\nProof: C3: shot out/a.png\nProof: C4 gap no sandbox\nProof: maybe',
  );
  assert.deepEqual(lines, [
    { id: "C1", kind: "test", ref: 'test/a.test.ts "adds"' },
    { id: "C2", kind: "run", ref: "npm test" },
    { id: "C3", kind: "shot", ref: "out/a.png" },
    { id: "C4", kind: "gap", ref: "no sandbox" },
  ]);
});

test("the run log keeps the verifier's commands and whether each ended well", () => {
  const list = runs({ id: "1", command: "npm  test", status: "completed" }, { id: "2", command: "npm run lint", status: "failed" });
  assert.deepEqual(
    list.map((r) => `${r.command} ${r.ok}`),
    ["npm test true", "npm run lint false"],
  );
});

test("tests count only when they went red then green, or pin old behaviour", async () => {
  const dir = folder({ "test/untouched.test.ts": "" });
  const lines = parseProof(
    [
      "Proof: C1 test test/a.test.ts",
      "Proof: C2 test test/same.test.ts",
      "Proof: C3 test test/old.test.ts",
      "Proof: C4 test test/untouched.test.ts",
      "Proof: C5 test test/none.test.ts",
    ].join("\n"),
  );
  const checked = await checkProof({ criteria: criteria(5), lines, redgreen, runs: [], folders: [dir] });
  assert.deepEqual(
    checked.map((c) => `${c.id} ${c.status} ${c.evidence[0].note}`),
    [
      "C1 proven fails on the base commit, passes now",
      "C2 weak passes without the change too",
      "C3 proven pins old behaviour in a legacy zone",
      "C4 weak an existing test this change did not touch",
      "C5 gap no such test file",
    ],
  );
});

test("runs must have happened and ended well, and a replay that fails is a gap", async () => {
  const ran = runs({ id: "1", command: "npm test -- test/a.test.ts", status: "completed" }, { id: "2", command: "node bin/x.js", status: "failed" });
  const lines = parseProof("Proof: C1 run npm test -- test/a.test.ts\nProof: C2 run node bin/x.js\nProof: C3 run curl evil.example\nProof: C4 run npm test");
  const seen = await checkProof({ criteria: criteria(4), lines, runs: ran, folders: [] });
  assert.deepEqual(
    seen.map((c) => `${c.status} ${c.evidence[0].note}`),
    ["proven seen, not replayed", "gap the command ended with an error", "gap the verifier did not run this command", "proven seen, not replayed"],
  );
  const replayed: string[] = [];
  const replay: ProofInputs["replay"] = async (r) => (replayed.push(r.command), { ok: !r.command.includes("a.test") });
  const again = await checkProof({ criteria: criteria(1), lines: lines.slice(0, 1), runs: ran, folders: [], replay });
  assert.deepEqual([again[0].status, again[0].evidence[0].note, replayed], ["gap", "failed when the Wizard ran it again", ["npm test -- test/a.test.ts"]]);
});

test("shots must be files inside the worktree or evidence folder, and get a hash", async () => {
  const dir = folder({ "shots/after.png": "PNG" });
  const lines = parseProof("Proof: C1 shot shots/after.png\nProof: C2 shot ../../etc/passwd\nProof: C3 gap no screen for this");
  const checked = await checkProof({ criteria: criteria(4), lines, runs: [], folders: [dir] });
  assert.equal(checked[0].status, "proven");
  assert.match(checked[0].evidence[0].sha256 ?? "", /^[0-9a-f]{64}$/);
  assert.deepEqual(
    checked.slice(1).map((c) => `${c.status} ${c.evidence[0].note}`),
    ["gap no such file", "gap no screen for this", "gap no proof line"],
  );
});

test("a bug fix needs one test that went red then green", async () => {
  const without = await checkProof({ criteria: criteria(0, true), lines: [], runs: [], folders: [] });
  assert.deepEqual(
    without.map((c) => `${c.id} ${c.status}`),
    ["BUG gap"],
  );
  const withRed = await checkProof({ criteria: criteria(0, true), lines: [], redgreen, runs: [], folders: [] });
  assert.deepEqual(
    withRed.map((c) => `${c.id} ${c.status} ${c.evidence[0].ref}`),
    ["BUG proven test/a.test.ts"],
  );
});

test("the Wizard replays a command only where the gate would allow it on its own", async () => {
  const dir = folder({
    "factory/autonomy.yaml": 'default_mode: manual\nzones:\n  - name: tools\n    paths: ["tools/**"]\n    mode: auto\n',
    "tools/ok.txt": "",
  });
  const replay = gateReplay(dir, dir);
  const [inAuto, noFile] = runs(
    { id: "1", command: `"${process.execPath}" -e ""`, status: "completed", path: "tools/ok.txt" },
    { id: "2", command: "npm test", status: "completed" },
  );
  assert.deepEqual(await replay(inAuto), { ok: true, output: "" });
  assert.equal(await replay(noFile), undefined);
});

test("a storyboard counts only when the Wizard played every step, and needs a screenshots setup", async () => {
  const lines = parseProof("Proof: C1 story proof/a.yaml\nProof: C2 story proof/b.yaml\nProof: C3 story proof/none.yaml");
  const frame = (ok: boolean, note: string) => ({ step: "expect Saved", ok, note, sha256: "f".repeat(64) });
  const story: ProofInputs["story"] = async (ref) =>
    ref.endsWith("a.yaml")
      ? { file: ref, ok: true, frames: [frame(true, "shown"), frame(true, "shown")] }
      : ref.endsWith("b.yaml")
        ? { file: ref, ok: false, frames: [frame(false, '"Saved" never showed')] }
        : undefined;
  const checked = await checkProof({ criteria: criteria(3), lines, runs: [], folders: [], story });
  assert.deepEqual(
    checked.map((c) => `${c.status} ${c.evidence[0].note}`),
    ["proven played 2 steps", 'gap expect Saved: "Saved" never showed', "gap no such storyboard in the verifier's worktree"],
  );
  assert.equal(checked[0].evidence[0].sha256, "f".repeat(64));
  const none = await checkProof({ criteria: criteria(1), lines, runs: [], folders: [] });
  assert.equal(none[0].evidence[0].note, "no screenshots setup in factory/wizard.yaml to play it");
});
