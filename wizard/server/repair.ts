// Repair loop for Wizard threads: after failed checks the Wizard decides whether the agent tries again or a person is needed, and writes the
// prompt that hands the failures back. A thread gets repair_tries tries (factory/wizard.yaml, default 3) and then stops as blocked with a named gap.
// Checks that could not run, governance checks, checks marked `on_fail: person` and a try that changed nothing always go to a person.
// So do checks that fail on the thread's starting commit: the agent did not break them, so it should not spend tries on them.
// A try changed nothing when the commit and the failing checks are the same as last time (their output can differ, e.g. log paths).
import type { CheckResult, CheckRun, CheckStep } from "./checks.ts";

export type Repair = { kind: "pass" } | { kind: "retry"; failed: string[] } | { kind: "person"; gap: string; failed: string[] };

export const DEFAULT_TRIES = 3;
const GOVERNANCE = ["autonomy", "connectors", "projects"];
const DETAIL_LINES = 12;

export function readTries(raw: unknown): number {
  const tries = Number(raw ?? DEFAULT_TRIES);
  return Number.isInteger(tries) && tries >= 0 ? tries : DEFAULT_TRIES;
}

const still = (failed: string[]) => `${failed.join(", ")} still ${failed.length === 1 ? "fails" : "fail"}`;
const names = (results: CheckResult[]) => results.filter((r) => !r.ok).map((r) => r.name);

export function classify(run: CheckRun, steps: CheckStep[], previous?: CheckRun, base?: string): Repair {
  if (run.ok) return { kind: "pass" };
  const failed = names(run.results);
  if (failed.length === 0) return { kind: "person", gap: "The checks could not run on this computer.", failed };
  const person = new Set([...GOVERNANCE, ...steps.filter((s) => s.on_fail === "person").map((s) => s.name)]);
  const needsPerson = failed.filter((f) => person.has(f));
  if (needsPerson.length > 0) return { kind: "person", gap: `${needsPerson.join(", ")} failed, which needs a person to decide.`, failed };
  if (base && run.commit === base && run.clean) {
    return {
      kind: "person",
      gap: `${failed.join(", ")} already ${failed.length === 1 ? "fails" : "fail"} before any change. Fix ${failed.length === 1 ? "it" : "them"} in the repo, or remove ${failed.length === 1 ? "it" : "them"} from checks in factory/wizard.yaml.`,
      failed,
    };
  }
  if (previous && !previous.ok && previous.commit === run.commit && names(previous.results).join() === failed.join()) {
    return { kind: "person", gap: `The last fix changed nothing: ${still(failed)}.`, failed };
  }
  return { kind: "retry", failed };
}

function budgetGap(failed: string[], tries: number): string {
  return `${still(failed)} after ${tries} ${tries === 1 ? "try" : "tries"}.`;
}

function repairPrompt(run: CheckRun, attempt: number, budget: number): string {
  const text = run.results.filter((r) => !r.ok).map((r) => [`✗ ${r.name}`, ...r.details.slice(-DETAIL_LINES).map((d) => `  ${d}`)].join("\n"));
  return [
    `The checks failed at commit ${run.commit.slice(0, 7)}. Read the output below, fix the cause (not the check), and commit.`,
    "",
    ...text,
    "",
    `Fix the failing checks, commit, and stop (try ${attempt} of ${budget}).`,
  ].join("\n");
}

export type Step =
  | { kind: "none"; tries: number }
  | { kind: "try"; tries: number; prompt: string; data: { try: number; of: number; commit: string; failed: string[] } }
  | { kind: "stop"; tries: number; data: { reason: "person" | "budget"; gap: string; tries: number; commit: string; failed: string[] } };

export function nextStep(run: CheckRun, steps: CheckStep[], tries: number, budget: number, previous?: CheckRun, base?: string): Step {
  const repair = classify(run, steps, previous, base);
  if (repair.kind === "pass") return { kind: "none", tries: 0 };
  if (budget === 0) return { kind: "none", tries };
  if (repair.kind === "retry" && tries < budget) {
    const attempt = tries + 1;
    return {
      kind: "try",
      tries: attempt,
      prompt: repairPrompt(run, attempt, budget),
      data: { try: attempt, of: budget, commit: run.commit, failed: repair.failed },
    };
  }
  const [reason, gap] = repair.kind === "person" ? (["person", repair.gap] as const) : (["budget", budgetGap(repair.failed, tries)] as const);
  return { kind: "stop", tries, data: { reason, gap, tries, commit: run.commit, failed: repair.failed } };
}
