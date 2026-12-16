// Proof lines and the proof checker (specs/proof): Verify ends with one line per criterion, "Proof: C1 test <file>", "run <command>",
// "shot <file>" or "gap <why>". The Wizard then checks each line itself, so proof is never just the agent's word. A test must have gone
// red then green on the base commit (redgreen.ts), or pin old behaviour in a legacy zone. A run must be a command the verifier really
// ran (its logged tool calls, collected by RunLog) that ended well; the Wizard runs it again when the gate would allow it, else it is
// "seen, not replayed". A shot must be a file in the verifier's worktree or the evidence folder, and gets a SHA-256. A criterion with
// no proof line, or only failed ones, is a gap. A bug fix needs one test that went red then green. A replay goes through the same gate
// rules as the agent's own calls, in an auto zone only, and stops after 5 minutes. A story is a storyboard (storyboard.ts) the Wizard plays
// itself against the app at the verified commit; it counts only when every step passed.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import type * as acp from "@agentclientprotocol/sdk";
import type { Criteria, Criterion } from "./criteria.ts";
import type { RedGreen } from "./redgreen.ts";
import type { StoryRecord } from "./storyboard.ts";
import { shell } from "./checks.ts";
import { judge, readGate } from "./gate.ts";

type ProofKind = "test" | "run" | "shot" | "story" | "gap";
type Status = "proven" | "weak" | "gap";
export interface ProofLine {
  id: string;
  kind: ProofKind;
  ref: string;
}
export interface Run {
  command: string;
  ok: boolean;
  call: acp.ToolCallUpdate;
}
interface Evidence {
  kind: ProofKind;
  ref: string;
  status: Status;
  note: string;
  sha256?: string;
}
export interface Checked extends Criterion {
  status: Status;
  evidence: Evidence[];
}
export interface ProofInputs {
  criteria: Criteria;
  lines: ProofLine[];
  redgreen?: RedGreen;
  runs: Run[];
  folders: string[];
  replay?: (run: Run) => Promise<{ ok: boolean } | undefined>;
  story?: (ref: string) => Promise<StoryRecord | undefined>;
}

const LINE = /^\W*proof\W*\s*(C\d+)\s*:?\s+(test|run|shot|story|gap)\s+(.+?)\s*$/i;
const RANK: Record<Status, number> = { proven: 2, weak: 1, gap: 0 };
const squash = (s: string) =>
  s
    .replace(/^`+|`+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

export function parseProof(reply: string): ProofLine[] {
  return reply
    .split("\n")
    .map((l) => LINE.exec(l.trim()))
    .filter((m): m is RegExpExecArray => Boolean(m))
    .map((m) => ({ id: m[1].toUpperCase(), kind: m[2].toLowerCase() as ProofKind, ref: squash(m[3]) }));
}

export class RunLog {
  private readonly calls = new Map<string, acp.ToolCallUpdate>();

  add(update: acp.SessionUpdate): void {
    if (update.sessionUpdate !== "tool_call" && update.sessionUpdate !== "tool_call_update") return;
    this.calls.set(update.toolCallId, { ...this.calls.get(update.toolCallId), ...update });
  }

  runs(): Run[] {
    const command = (c: acp.ToolCallUpdate) => String((c.rawInput as { command?: unknown } | undefined)?.command ?? c.title ?? "");
    return [...this.calls.values()]
      .filter((c) => c.kind === "execute" && command(c))
      .map((c) => ({ command: squash(command(c)), ok: c.status === "completed", call: c }));
  }
}

function hashOf(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function checkTest(ref: string, redgreen: RedGreen | undefined, folders: string[]): Evidence {
  const file = ref.split(/\s/)[0].replace(/:\d+$/, "");
  const run = redgreen?.tests.find((t) => t.file === file);
  const e = (status: Status, note: string): Evidence => ({ kind: "test", ref: file, status, note });
  if (run?.kind === "red-green") return e("proven", "fails on the base commit, passes now");
  if (run?.kind === "pins") return e("proven", "pins old behaviour in a legacy zone");
  if (run?.kind === "red-weak") return e("weak", "fails on base only because the code it imports is new");
  if (run?.kind === "always-green") return e("weak", "passes without the change too");
  if (folders.some((f) => existsSync(join(f, file)))) return e("weak", "an existing test this change did not touch");
  return e("gap", "no such test file");
}

async function checkRun(ref: string, runs: Run[], replay: ProofInputs["replay"]): Promise<Evidence> {
  const ran = runs.filter((r) => r.command === ref || r.command.includes(ref));
  const e = (status: Status, note: string): Evidence => ({ kind: "run", ref, status, note });
  if (ran.length === 0) return e("gap", "the verifier did not run this command");
  const good = ran.find((r) => r.ok);
  if (!good) return e("gap", "the command ended with an error");
  const again = replay ? await replay(good) : undefined;
  if (!again) return e("proven", "seen, not replayed");
  return again.ok ? e("proven", "replayed by the Wizard") : e("gap", "failed when the Wizard ran it again");
}

function checkShot(ref: string, folders: string[]): Evidence {
  const inside = (f: string) => (isAbsolute(ref) ? ref : join(f, ref));
  const path = folders.map(inside).find((p) => folders.some((f) => !relative(f, p).startsWith("..")) && existsSync(p) && statSync(p).isFile());
  if (!path) return { kind: "shot", ref, status: "gap", note: "no such file" };
  return { kind: "shot", ref, status: "proven", note: "file saved", sha256: hashOf(path) };
}

async function checkStory(ref: string, story: ProofInputs["story"]): Promise<Evidence> {
  const e = (status: Status, note: string, sha256?: string): Evidence => ({ kind: "story", ref, status, note, ...(sha256 ? { sha256 } : {}) });
  if (!story) return e("gap", "no screenshots setup in factory/wizard.yaml to play it");
  const played = await story(ref);
  if (!played) return e("gap", "no such storyboard in the verifier's worktree");
  const failed = played.frames.find((f) => !f.ok);
  if (played.ok) return e("proven", `played ${played.frames.length} step${played.frames.length === 1 ? "" : "s"}`, played.frames.at(-1)?.sha256);
  return e("gap", played.error ?? (failed ? `${failed.step}: ${failed.note}` : "no steps played"));
}

export async function checkProof(inputs: ProofInputs): Promise<Checked[]> {
  const checked: Checked[] = [];
  for (const c of inputs.criteria.list) {
    const evidence: Evidence[] = [];
    for (const line of inputs.lines.filter((l) => l.id === c.id)) {
      if (line.kind === "test") evidence.push(checkTest(line.ref, inputs.redgreen, inputs.folders));
      else if (line.kind === "run") evidence.push(await checkRun(line.ref, inputs.runs, inputs.replay));
      else if (line.kind === "shot") evidence.push(checkShot(line.ref, inputs.folders));
      else if (line.kind === "story") evidence.push(await checkStory(line.ref, inputs.story));
      else evidence.push({ kind: "gap", ref: line.ref, status: "gap", note: line.ref });
    }
    if (evidence.length === 0) evidence.push({ kind: "gap", ref: "", status: "gap", note: "no proof line" });
    const status = evidence.reduce<Status>((best, e) => (RANK[e.status] > RANK[best] ? e.status : best), "gap");
    checked.push({ ...c, status, evidence });
  }
  if (inputs.criteria.bug) {
    const red = inputs.redgreen?.tests.find((t) => t.kind === "red-green");
    const evidence: Evidence = red
      ? { kind: "test", ref: red.file, status: "proven", note: "fails on the base commit, passes now" }
      : { kind: "gap", ref: "", status: "gap", note: "a bug fix needs a test that fails without the fix" };
    checked.push({ id: "BUG", text: "A test fails without the fix", source: "issue", status: evidence.status, evidence: [evidence] });
  }
  return checked;
}

const REPLAY_MS = 5 * 60_000;

export function gateReplay(repo: string, tree: string, timeout = REPLAY_MS): NonNullable<ProofInputs["replay"]> {
  const { map, tools } = readGate(repo);
  return async (run) => (judge(map, tools, run.call, tree).verdict === "allow" ? shell(run.command, tree, process.env, timeout) : undefined);
}
