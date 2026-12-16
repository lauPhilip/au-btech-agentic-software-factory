// Tests for the Wizard's repair loop (wizard/server/repair.ts): failed checks go back to the agent within a retry budget, and what needs a person
// goes to a person: checks that could not run, governance checks, a fix that changed nothing, and checks that already failed before any change.
// Split from test/verify.test.ts, which hit the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as acp from "@agentclientprotocol/sdk";
import { readChecks, type CheckRun } from "../wizard/server/checks.ts";
import { classify, nextStep, readTries } from "../wizard/server/repair.ts";
import { Hub, type DeskEvent } from "../wizard/server/hub.ts";
import { DEFAULT_CONFIG, Sessions } from "../wizard/server/sessions.ts";

const node = (code: string) => `"${process.execPath}" -e "${code}"`;

function tempRepo(): { dir: string } {
  const dir = mkdtempSync(join(tmpdir(), "repair-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" });
  git("init", "-q");
  writeFileSync(join(dir, "a.ts"), "export {};\n");
  git("add", ".");
  git("commit", "-qm", "init");
  return { dir };
}

const failing = (name: string, details: string[] = ["boom"]): CheckRun => ({
  commit: "c".repeat(40),
  clean: true,
  ok: false,
  scope: "related",
  output: "",
  results: [
    { name: "lint", ok: true, details: [] },
    { name, ok: false, details },
  ],
});

test("the repair loop retries within the budget and sends what needs a person to a person", () => {
  const steps = [
    { name: "tests", run: "x" },
    { name: "deploy", run: "y", on_fail: "person" as const },
  ];
  assert.deepEqual(nextStep({ ...failing("tests"), ok: true, results: [] }, steps, 2, 3), { kind: "none", tries: 0 });
  const first = nextStep(failing("tests"), steps, 0, 3);
  assert.equal(first.kind, "try");
  assert.equal(first.tries, 1);
  assert.match(first.kind === "try" ? first.prompt : "", /✗ tests\n  boom[\s\S]*\(try 1 of 3\)\.$/);
  const out = nextStep(failing("tests"), steps, 3, 3);
  assert.deepEqual(out.kind === "stop" && [out.data.reason, out.data.gap], ["budget", "tests still fails after 3 tries."]);
  const same = nextStep(failing("tests"), steps, 1, 3, failing("tests"));
  assert.deepEqual(same.kind === "stop" && [same.data.reason, same.data.gap], ["person", "The last fix changed nothing: tests still fails."]);
  assert.equal(nextStep(failing("tests", ["log at 12:01"]), steps, 1, 3, failing("tests")).kind, "stop");
  assert.equal(nextStep({ ...failing("tests"), commit: "d".repeat(40) }, steps, 1, 3, failing("tests")).kind, "try");
  const atStart = nextStep(failing("tests"), steps, 0, 3, undefined, "c".repeat(40));
  assert.deepEqual(atStart.kind === "stop" && [atStart.data.reason, atStart.data.gap], [
    "person",
    "tests already fails before any change. Fix it in the repo, or remove it from checks in factory/wizard.yaml.",
  ]);
  assert.equal(nextStep({ ...failing("tests"), clean: false }, steps, 0, 3, undefined, "c".repeat(40)).kind, "try");
  assert.equal(classify(failing("deploy"), steps).kind, "person");
  assert.match(classify(failing("autonomy"), steps).kind === "person" ? (classify(failing("autonomy"), steps) as { gap: string }).gap : "", /needs a person/);
  assert.deepEqual(classify({ ...failing("tests"), results: [] }, steps), { kind: "person", gap: "The checks could not run on this computer.", failed: [] });
  assert.deepEqual(nextStep(failing("tests"), steps, 0, 0), { kind: "none", tries: 0 });
  assert.deepEqual([readTries(undefined), readTries(5), readTries(-1), readTries("x")], [3, 5, 3, 3]);
  assert.throws(() => readChecks([{ name: "t", run: "x", on_fail: "never" }]), /on_fail/);
});

test("a thread hands failed checks back to the agent until the budget runs out, then stops as blocked", async () => {
  const { dir } = tempRepo();
  const prompts: string[] = [];
  let cwd = "";
  const agent = () =>
    acp
      .agent({ name: "fixer" })
      .onRequest(acp.methods.agent.initialize, () => ({ protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: {} }))
      .onRequest(acp.methods.agent.session.new, ({ params }) => ((cwd = params.cwd), { sessionId: "f1" }))
      .onRequest(acp.methods.agent.session.prompt, ({ params }) => {
        prompts.push(params.prompt.map((p) => (p.type === "text" ? p.text : "")).join(""));
        writeFileSync(join(cwd, "try.txt"), `${prompts.length}\n`);
        execFileSync("git", ["-C", cwd, "add", "try.txt"]);
        execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "try"]);
        return { stopReason: "end_turn" as const };
      });
  const events: DeskEvent[] = [];
  const hub = new Hub(() => ({ type: "hello" }));
  hub.broadcast = (e) => void events.push(e);
  const config = { ...DEFAULT_CONFIG, repairTries: 2, checks: [{ name: "tests", run: node("console.log(Date.now()); process.exit(1)") }] };
  const sessions = new Sessions(dir, hub, config, () => ({ target: agent() }));
  await sessions.start("Change a");
  for (let i = 0; i < 500 && !events.some((e) => e.type === "repair.stop"); i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(prompts.length, 3);
  assert.match(prompts[2], /The checks failed at commit [0-9a-f]{7}[\s\S]*✗ tests[\s\S]*\(try 2 of 2\)\.$/);
  const stop = events.find((e) => e.type === "repair.stop")?.data as { reason: string; gap: string };
  assert.deepEqual([stop.reason, stop.gap], ["budget", "tests still fails after 2 tries."]);
  assert.equal(sessions.list()[0].state, "blocked");
  await sessions.closeAll();
  const [logFile] = readdirSync(join(dir, ".factory/wizard"));
  const lines = readFileSync(join(dir, ".factory/wizard", logFile), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  const valid = new Ajv2020().compile(JSON.parse(readFileSync("factory/events.schema.json", "utf8")));
  assert.ok(
    lines.every((l) => valid(l)),
    JSON.stringify(valid.errors),
  );
  assert.deepEqual(
    lines.filter((l) => l.type.startsWith("repair.")).map((l) => l.type),
    ["repair.try", "repair.try", "repair.stop"],
  );
});

test("checks that finish while a person's next turn runs do not send a repair into that turn", { timeout: 20_000 }, async () => {
  const { dir } = tempRepo();
  const prompts: string[] = [];
  let [active, most, cwd] = [0, 0, ""];
  const agent = () =>
    acp
      .agent({ name: "slow" })
      .onRequest(acp.methods.agent.initialize, () => ({ protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: {} }))
      .onRequest(acp.methods.agent.session.new, ({ params }) => ((cwd = params.cwd), { sessionId: "s1" }))
      .onRequest(acp.methods.agent.session.prompt, async ({ params }) => {
        prompts.push(params.prompt.map((p) => (p.type === "text" ? p.text : "")).join(""));
        writeFileSync(join(cwd, "a.ts"), `export const n = ${prompts.length};\n`);
        most = Math.max(most, ++active);
        await new Promise((r) => setTimeout(r, prompts.length === 2 ? 1500 : 10));
        active--;
        return { stopReason: "end_turn" as const };
      });
  const events: DeskEvent[] = [];
  const hub = new Hub(() => ({ type: "hello" }));
  hub.broadcast = (e) => void events.push(e);
  const config = { ...DEFAULT_CONFIG, repairTries: 2, checks: [{ name: "tests", run: node("setTimeout(() => process.exit(1), 500)") }] };
  const sessions = new Sessions(dir, hub, config, () => ({ target: agent() }));
  const id = await sessions.start("Change a");
  for (let i = 0; i < 200 && prompts.length < 1; i++) await new Promise((r) => setTimeout(r, 10));
  await new Promise((r) => setTimeout(r, 100));
  await sessions.prompt(id, "Go on");
  for (let i = 0; i < 500 && !events.some((e) => e.type === "repair.stop"); i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(most, 1);
  assert.equal(prompts[1], "Go on");
  await sessions.closeAll();
});
