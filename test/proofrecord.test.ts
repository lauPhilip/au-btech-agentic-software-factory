// Tests for the proof record and gate (specs/proof, ADR-0007): status per commit, the hold before a draft PR, the logged override,
// Verify that starts by itself in auto zones, and the proof check when a verdict comes in. A new file because test/verify.test.ts is full.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hub, type DeskEvent } from "../wizard/server/hub.ts";
import { RunLog } from "../wizard/server/proof.ts";
import {
  autoVerify,
  makeRecord,
  proofGate,
  proofHold,
  proofSection,
  proofStatus,
  proofSummary,
  proveVerdict,
  saveProof,
  type ProofRecord,
} from "../wizard/server/proofrecord.ts";
import type { CheckRun } from "../wizard/server/checks.ts";

const ok = (id: string) => ({ id, text: id, source: "issue" as const, status: "proven" as const, evidence: [] });
const gap = (id: string) => ({
  id,
  text: id,
  source: "issue" as const,
  status: "gap" as const,
  evidence: [{ kind: "gap" as const, ref: "", status: "gap" as const, note: "no proof line" }],
});
const C = "c".repeat(40);

test("a record is proven, has gaps, or is not proven, and counts red then green kinds", () => {
  assert.equal(makeRecord(C, "verified", "v", [ok("C1")]).status, "proven");
  assert.equal(makeRecord(C, "verified", "v", [ok("C1"), gap("C2")]).status, "gaps");
  assert.equal(makeRecord(C, "not verified", "v", [ok("C1")]).status, "not proven");
  assert.equal(proofStatus("not verifiable", []), "not proven");
  const dir = mkdtempSync(join(tmpdir(), "record-"));
  assert.equal(JSON.parse(readFileSync(saveProof(dir, makeRecord(C, "verified", "v", [gap("C1")])), "utf8")).status, "gaps");
  const tests = [
    { file: "a", base: "fail" as const, kind: "red-green" as const, legacy: false, output: "" },
    { file: "b", base: "pass" as const, kind: "always-green" as const, legacy: false, output: "" },
  ];
  assert.deepEqual(makeRecord(C, "verified", "v", [], { commit: C, base: "b", tests, skipped: [] }).redgreen, { "red-green": 1, "always-green": 1 });
});

test("the hold: no record or an old one, not proven, and gaps only in auto runs", () => {
  const gaps = makeRecord(C, "verified", "v", [ok("C1"), gap("C2")]);
  assert.match(proofHold(undefined, C, false) ?? "", /^Proof: no Verify verdict for ccccccc yet/);
  assert.match(proofHold(gaps, "d".repeat(40), false) ?? "", /^Proof: no Verify verdict for ddddddd/);
  assert.match(proofHold(makeRecord(C, "not verified", "v", []), C, false) ?? "", /^Proof: Verify said "not verified" at ccccccc/);
  assert.equal(proofHold(gaps, C, false), undefined);
  assert.equal(proofHold(gaps, C, true), "Proof: gaps at ccccccc: C2 no proof line");
  assert.equal(proofHold(makeRecord(C, "verified", "v", [ok("C1")]), C, true), undefined);
});

test("the gate throws the hold, and a reason opens it anyway with an override in the log", () => {
  const logged: unknown[][] = [];
  const log = (...args: unknown[]) => void logged.push(args);
  assert.throws(() => proofGate({ id: "t", repo: "." }, C, undefined, log), /^Error: Proof: no Verify verdict/);
  assert.throws(() => proofGate({ id: "t", repo: "." }, C, "  ", log), /Proof:/);
  proofGate({ id: "t", repo: "." }, C, " docs only ", log);
  assert.deepEqual(
    logged.map(([id, type, data, who]) => [id, type, (data as { reason: string }).reason, who]),
    [["t", "proof.override", "docs only", { actor: "human" }]],
  );
  proofGate({ id: "t", repo: ".", proof: makeRecord(C, "verified", "v", [ok("C1")]) }, C, undefined, log);
  assert.equal(logged.length, 1);
});

test("Verify starts by itself only for a passing full run at a new commit with every change in an auto zone", () => {
  const dir = mkdtempSync(join(tmpdir(), "auto-"));
  const git = (...a: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).trim();
  git("init", "-q");
  mkdirSync(join(dir, "factory"));
  writeFileSync(join(dir, "factory/autonomy.yaml"), 'default_mode: manual\nzones:\n  - name: docs\n    paths: ["docs/**"]\n    mode: auto\n');
  git("add", ".");
  git("commit", "-qm", "base");
  const base = git("rev-parse", "HEAD");
  const run = (over: Partial<CheckRun> = {}): CheckRun => ({ commit: C, clean: true, ok: true, scope: "full", results: [], output: "", ...over });
  assert.equal(autoVerify(dir, dir, base, run(), undefined), false);
  mkdirSync(join(dir, "docs"));
  writeFileSync(join(dir, "docs/a.md"), "x");
  assert.equal(autoVerify(dir, dir, base, run(), undefined), true);
  assert.equal(autoVerify(dir, dir, base, run(), C), false);
  assert.equal(autoVerify(dir, dir, base, run({ scope: "related" }), undefined), false);
  assert.equal(autoVerify(dir, dir, base, run({ ok: false }), undefined), false);
  writeFileSync(join(dir, "src.ts"), "x");
  assert.equal(autoVerify(dir, dir, base, run(), undefined), false);
});

test("a verdict runs the proof check, saves the record and logs proof.checked, once", async () => {
  const repo = mkdtempSync(join(tmpdir(), "prove-"));
  const runs = new RunLog();
  runs.add({ sessionUpdate: "tool_call", toolCallId: "1", title: "npm test", kind: "execute", status: "completed", rawInput: { command: "npm test" } });
  let stopped = 0;
  const author: Parameters<typeof proveVerdict>[0] = {
    id: "a",
    repo,
    criteria: {
      list: [
        { id: "C1", text: "works", source: "issue" },
        { id: "C2", text: "fast", source: "issue" },
      ],
      bug: false,
    },
    verifying: { commit: C, id: "v", runs, stop: () => void stopped++ },
  };
  const logged: string[] = [];
  const sent: DeskEvent[] = [];
  const hub = new Hub(() => ({ type: "hello" }));
  hub.attach((e) => void sent.push(e));
  const deps = { log: (_id: string, type: string) => void logged.push(type), hub };
  const verifier = { id: "v", reply: "Proof: C1 run npm test\nVerdict: verified", worktree: repo };
  const record = (await proveVerdict(author, verifier, { commit: C, verdict: "verified", verifier: "v" }, deps)) as ProofRecord;
  assert.deepEqual([record.status, record.criteria.map((c) => c.status)], ["gaps", ["proven", "gap"]]);
  assert.deepEqual([logged, stopped, author.proof?.status], [["proof.checked"], 1, "gaps"]);
  assert.equal(JSON.parse(readFileSync(join(repo, ".factory/results", `${C}-proof.json`), "utf8")).status, "gaps");
  assert.ok(sent.some((e) => e.type === "proof.checked" && e.session === "a"));
  assert.equal(await proveVerdict(author, verifier, { commit: C, verdict: "verified", verifier: "v" }, deps), undefined);
});

test("the PR body gets a Proof table and a Gaps list, and the acceptance record a short summary", () => {
  const run = {
    ...ok("C1"),
    text: "Export | CSV \\ TSV",
    evidence: [{ kind: "run" as const, ref: "npm test", status: "proven" as const, note: "seen, not replayed" }],
  };
  const record = makeRecord(C, "verified", "v", [run, gap("C2")], {
    commit: C,
    base: "b",
    skipped: [],
    tests: [{ file: "a", base: "fail", kind: "red-green", legacy: false, output: "" }],
  });
  const body = proofSection(record, C);
  assert.match(body, /^## Proof\n\nProof at ccccccc: \*\*gaps\*\*\. Verify said "verified"/);
  assert.match(body, /^\| C1 Export \\\| CSV \\\\ TSV \| proven \| run `npm test`: seen, not replayed \|$/m);
  assert.match(body, /^\| C2 C2 \| gap \| no proof line \|$/m);
  assert.match(body, /Tests on the base commit: 1 red-green\./);
  assert.match(body, /### Gaps\n\n- C2 C2: no proof line/);
  assert.equal(proofSection(undefined, C, "docs only"), "## Proof\n\nNo proof for ccccccc. A person opened it anyway. Reason: docs only");
  assert.deepEqual(proofSummary(record, C), { status: "gaps", current: true, gaps: ["C2"], criteria: 2 });
  assert.deepEqual(proofSummary(record, "d".repeat(40)), { status: "not proven", current: false });
});
